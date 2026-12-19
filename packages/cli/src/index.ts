#!/usr/bin/env node
import { extname, dirname, resolve } from "node:path";
import { stat, access, readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import {
  FormatterRegistry,
  scanFiles,
  detectConfig,
  fileExtension,
  findAdapter,
  resolveFormatter,
  loadConfig,
  resolveFiles,
  runResolved,
  starterConfig,
  type FormatterAdapter,
  type FormatResult,
  runProcess,
} from "@unify/core";
import { createBundledAdapters } from "@unify/bundled";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`Unify v${VERSION}

Usage:
  unify <command> [path] [options]

Commands:
  init [--autodetect]  Create .unifyrc.json (autodetect: from project files and frameworks)
  list              List registered formatter adapters
  languages         List languages and file types supported by adapters
  config [validate] Show or validate the active .unifyrc.json
  scan [path]       Detect supported files in a workspace
  format [path]     Format supported files in a workspace
  check [path]      Check whether supported files are formatted
  install <tool>    Install a supported formatter (asks for confirmation)
  doctor            Check runtime prerequisites
  --version         Print version
  --help            Show this help

Options:
  --diff            Show formatting differences (check only)\n  --concurrency N   Run up to N formatter groups at once (1-32)\n  --progress        Show formatter progress on stderr\n  --json            Print machine-readable JSON output
`);
}

async function supports(
  adapter: FormatterAdapter,
  file: string,
  cwd: string
): Promise<boolean> {
  try {
    if (adapter.supportsFile) return await adapter.supportsFile(file, cwd);
    const extension = fileExtension(file);
    return adapter.extensions.some((item) => item.toLowerCase() === extension);
  } catch {
    return false;
  }
}

function output(value: unknown, json: boolean): void {
  if (json) console.log(JSON.stringify(value, null, 2));
  else if (typeof value === "string") console.log(value);
  else console.log(value);
}

function reportResult(
  command: "format" | "check",
  result: FormatResult & {
    issues?: readonly { file?: string; message: string }[];
  },
  json: boolean,
  showDiff = false
): void {
  if (json) {
    output(
      {
        command,
        success: result.success,
        formattedFiles: result.formattedFiles,
        unchangedFiles: result.unchangedFiles,
        errors: result.errors,
        issues: result.issues ?? [],
        ...(showDiff ? { diffs: result.diffs ?? [] } : {}),
      },
      true
    );
    return;
  }
  if (command === "format")
    console.log(
      `Formatted ${result.formattedFiles.length} file(s); ${result.unchangedFiles.length} unchanged.`
    );
  else if (result.success)
    console.log(`All ${result.unchangedFiles.length} file(s) are formatted.`);
  else
    console.error(`Needs formatting: ${result.formattedFiles.length} file(s).`);
  for (const error of [...(result.issues ?? []), ...result.errors])
    console.error(`${error.file ? error.file + ": " : ""}${error.message}`);
  if (showDiff) {
    if (result.diffs?.length)
      for (const item of result.diffs)
        process.stdout.write(
          item.diff.endsWith("\n") ? item.diff : item.diff + "\n"
        );
    else if (result.formattedFiles.length)
      console.error(
        "One or more adapters reported files needing formatting but did not provide diff text."
      );
  }
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const json = rawArgs.includes("--json");
  const args = rawArgs.filter((item) => item !== "--json");
  const command = args[0] ?? "--help";
  const concurrencyIndex = args.indexOf("--concurrency");
  const concurrencyValue =
    concurrencyIndex >= 0 ? Number(args[concurrencyIndex + 1]) : 1;
  if (
    !Number.isInteger(concurrencyValue) ||
    concurrencyValue < 1 ||
    concurrencyValue > 32
  ) {
    if (concurrencyIndex >= 0) {
      console.error("--concurrency must be an integer between 1 and 32.");
      process.exitCode = 2;
      return;
    }
  }
  const progress = args.includes("--progress");
  const target =
    args.find(
      (item, index) =>
        !item.startsWith("-") &&
        item !== command &&
        item !== "validate" &&
        !(index > 0 && args[index - 1] === "--concurrency")
    ) ?? ".";
  if (command === "--help" || command === "help") return printHelp();
  if (command === "--version" || command === "-v") {
    output(VERSION, json);
    return;
  }

  const registry = new FormatterRegistry();
  for (const adapter of createBundledAdapters()) registry.register(adapter);
  const adapters = registry.list();

  if (command === "list") {
    const data = adapters.map((adapter) => ({
      name: adapter.name,
      languages: adapter.languages,
      extensions: adapter.extensions,
      dynamicFileDetection: adapter.extensions.length === 0,
    }));
    if (json) output({ adapters: data }, true);
    else
      for (const item of data)
        console.log(
          `${item.name}  (${item.extensions.length ? item.extensions.join(", ") : "dynamic file detection"})`
        );
    return;
  }

  if (command === "languages") {
    const data = adapters.map((adapter) => ({
      formatter: adapter.name,
      languages: adapter.languages,
      extensions: adapter.extensions,
      dynamicLanguageDetection: adapter.languages.length === 0,
      dynamicFileDetection: adapter.extensions.length === 0,
    }));
    if (json) output({ languages: data }, true);
    else
      for (const item of data)
        console.log(
          `${item.formatter}: ${item.languages.length ? item.languages.join(", ") : "detected dynamically"}; ${item.extensions.length ? item.extensions.join(", ") : "file types detected dynamically"}`
        );
    return;
  }

  if (command === "config") {
    const loaded = await loadConfig({ cwd: process.cwd() });
    const data = { valid: true, path: loaded.path, config: loaded.config };
    if (json) output(data, true);
    else if (!loaded.path)
      console.log(
        "No .unifyrc.json found. Unify is using its default configuration."
      );
    else {
      console.log(`Configuration: ${loaded.path}`);
      console.log(JSON.stringify(loaded.config, null, 2));
      if (args.includes("validate")) console.log("Configuration is valid.");
    }
    return;
  }

  if (command === "install") {
    const requested = args.find(
      (item) => !item.startsWith("-") && item !== command
    );
    if (!requested) {
      console.error("Usage: unify install <prettier|php-cs-fixer> [--yes]");
      process.exitCode = 2;
      return;
    }

    let executable: string;
    let installArgs: string[];
    let description: string;
    if (requested === "prettier") {
      const exists = async (path: string) =>
        access(resolve(path)).then(
          () => true,
          () => false
        );
      const packageManager = await readFile(resolve("package.json"), "utf8")
        .then(
          (source) =>
            (JSON.parse(source) as { packageManager?: string })
              .packageManager ?? ""
        )
        .catch(() => "");
      if (
        packageManager.startsWith("pnpm@") ||
        (await exists("pnpm-lock.yaml"))
      ) {
        executable = "pnpm";
        installArgs = ["add", "-D", "prettier"];
      } else if (
        packageManager.startsWith("yarn@") ||
        (await exists("yarn.lock"))
      ) {
        executable = "yarn";
        installArgs = ["add", "--dev", "prettier"];
      } else if (
        packageManager.startsWith("bun@") ||
        (await exists("bun.lock")) ||
        (await exists("bun.lockb"))
      ) {
        executable = "bun";
        installArgs = ["add", "--dev", "prettier"];
      } else {
        executable = "npm";
        installArgs = ["install", "--save-dev", "prettier"];
      }
      description = `Install Prettier as a project development dependency using ${executable}.`;
    } else if (requested === "php-cs-fixer") {
      executable = "composer";
      installArgs = ["require", "--dev", "friendsofphp/php-cs-fixer"];
      description =
        "Install PHP-CS-Fixer as a Composer development dependency.";
    } else {
      console.error(
        `Unify cannot install '${requested}' automatically yet. Install it with its official package manager and ensure it is available to the project.`
      );
      process.exitCode = 2;
      return;
    }

    if (!args.includes("--yes")) {
      if (!stdin.isTTY || !stdout.isTTY) {
        console.error(
          "Installation requires confirmation. Re-run interactively or pass --yes to explicitly approve it."
        );
        process.exitCode = 2;
        return;
      }
      const rl = createInterface({ input: stdin, output: stdout });
      let answer = "";
      try {
        answer = await rl.question(
          `${description}\nRun: ${executable} ${installArgs.join(" ")}\nContinue? [y/N] `
        );
      } finally {
        rl.close();
      }
      if (!["y", "yes"].includes(answer.trim().toLowerCase())) {
        console.log("Installation cancelled.");
        return;
      }
    }

    console.log(`Installing ${requested}...`);
    const result = await runProcess(executable, installArgs, {
      cwd: process.cwd(),
      timeoutMs: 10 * 60 * 1000,
    });
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.code !== 0) {
      console.error(`Installation failed (${result.code ?? "process error"}).`);
      process.exitCode = 1;
    } else {
      console.log(`${requested} installed successfully.`);
    }
    return;
  }

  if (command === "doctor") {
    const cwd = process.cwd();
    const configResult = await loadConfig({ cwd }).then(
      (loaded) => ({
        valid: true as const,
        loaded,
        error: undefined as string | undefined,
      }),
      (error: unknown) => ({
        valid: false as const,
        loaded: { config: {} as import("@unify/core").UnifyConfig, path: null },
        error: error instanceof Error ? error.message : String(error),
      })
    );
    const adapterChecks = await Promise.all(
      adapters.map(async (adapter) => {
        let available = false;
        let version: string | null = null;
        let error: string | undefined;
        try {
          available = await adapter.isAvailable(cwd);
          if (available && adapter.getVersion)
            version = await adapter.getVersion(cwd);
        } catch (cause) {
          error = cause instanceof Error ? cause.message : String(cause);
        }
        const configuredLanguages = Object.entries(
          configResult.loaded.config.languages ?? {}
        )
          .filter(([, rule]) =>
            [rule.formatter, ...(rule.fix ?? [])].some((name) =>
              findAdapter([adapter], name)
            )
          )
          .map(([language]) => language);
        return {
          name: adapter.name,
          available,
          version,
          requiredByConfig: configuredLanguages.length > 0,
          configuredLanguages,
          ...(error ? { error } : {}),
        };
      })
    );

    const unknownFormatters = Object.entries(
      configResult.loaded.config.languages ?? {}
    ).flatMap(([language, rule]) =>
      [...(rule.command ? [] : [rule.formatter]), ...(rule.fix ?? [])]
        .filter((name) => !resolveFormatter(adapters, name))
        .map((formatter) => ({ language, formatter }))
    );
    const requireFromProject = (await import("node:module")).createRequire(
      resolve(cwd, "package.json")
    );
    const pluginAliases: Record<string, string[]> = {
      "@shufo/prettier-plugin-blade": ["prettier-plugin-blade"],
    };
    const resolvePlugin = (name: string): string => {
      let failure: unknown;
      for (const candidate of [name, ...(pluginAliases[name] ?? [])]) {
        try {
          return requireFromProject.resolve(candidate);
        } catch (error) {
          failure = error;
        }
      }
      throw failure;
    };
    const pluginNames = [
      "@prettier/plugin-xml",
      "@zackad/prettier-plugin-twig",
      "@shufo/prettier-plugin-blade",
    ];
    const requiredPluginByLanguage: Record<string, string> = {
      svg: "@prettier/plugin-xml",
      xml: "@prettier/plugin-xml",
      twig: "@zackad/prettier-plugin-twig",
      blade: "@shufo/prettier-plugin-blade",
    };
    const configuredLanguages = configResult.loaded.config.languages ?? {};
    const plugins = pluginNames.map((name) => {
      const requiredByConfig = Object.entries(configuredLanguages).some(
        ([language, rule]) =>
          findAdapter(adapters, rule.formatter)?.name === "prettier" &&
          requiredPluginByLanguage[language] === name
      );
      try {
        return {
          name,
          available: true,
          requiredByConfig,
          path: resolvePlugin(name),
        };
      } catch {
        return { name, available: false, requiredByConfig };
      }
    });
    const report = {
      platform: process.platform,
      architecture: process.arch,
      node: process.version,
      config: {
        path: configResult.loaded.path,
        valid: configResult.valid,
        usingDefaults: configResult.loaded.path === null,
        ...(configResult.error ? { error: configResult.error } : {}),
      },
      formatters: adapterChecks,
      unknownFormatters,
      optionalPrettierPlugins: plugins,
    };
    const hasRequiredMissing = adapterChecks.some(
      (item) => item.requiredByConfig && !item.available
    );
    const hasRequiredPluginMissing = plugins.some(
      (plugin) => plugin.requiredByConfig && !plugin.available
    );
    const success =
      configResult.valid &&
      unknownFormatters.length === 0 &&
      !hasRequiredMissing &&
      !hasRequiredPluginMissing;
    if (json) output({ ...report, success }, true);
    else {
      console.log("Unify diagnostics");
      console.log(`  Node.js: ${process.version}`);
      console.log(`  Platform: ${process.platform} ${process.arch}`);
      console.log(
        `  Config: ${configResult.loaded.path ?? "not found (using defaults)"} (${configResult.valid ? "valid" : "invalid"})`
      );
      if (configResult.error) console.error(`    ${configResult.error}`);
      for (const item of adapterChecks) {
        const status = item.available
          ? `available${item.version ? ` — ${item.version}` : ""}`
          : "not found";
        console.log(
          `  ${item.name}: ${status}${item.requiredByConfig ? " [configured]" : " [optional]"}`
        );
        if (item.error) console.log(`    Error: ${item.error}`);
      }
      if (unknownFormatters.length) {
        console.error("  Unknown configured formatter(s):");
        for (const item of unknownFormatters)
          console.error(`    ${item.language}: ${item.formatter}`);
      }
      console.log("  Optional Prettier plugins:");
      for (const plugin of plugins)
        console.log(
          `    ${plugin.name}: ${plugin.available ? "available" : "not installed"}${plugin.requiredByConfig ? " [required by config]" : " [optional]"}`
        );
      console.log(
        success
          ? "Diagnostics completed without configuration blockers."
          : "Diagnostics found configuration or required-tool problems."
      );
    }
    if (!success) process.exitCode = 1;
    return;
  }

  if (command === "init") {
    const { writeFile, access } = await import("node:fs/promises");
    const path = resolve(".unifyrc.json");
    try {
      await access(path);
      console.error("A .unifyrc.json file already exists.");
      process.exitCode = 1;
      return;
    } catch {
      /* Create starter configuration. */
    }
    const detected = args.includes("--autodetect")
      ? await detectConfig(process.cwd())
      : undefined;
    const config = detected?.config ?? starterConfig();
    const serializedConfig = `${JSON.stringify(config, null, 2)}\n`;
    // Validate before writing so a future serializer change cannot create a broken config.
    JSON.parse(serializedConfig);
    await writeFile(path, serializedConfig, "utf8");
    output(
      json
        ? {
            created: path,
            ...(detected && { frameworks: detected.frameworks }),
          }
        : detected
          ? `Created .unifyrc.json (${detected.languages.join(", ") || "no supported languages"}${detected.frameworks.length ? `; ${detected.frameworks.join(", ")}` : ""})`
          : "Created .unifyrc.json",
      json
    );
    if (!json)
      for (const hint of detected?.hints ?? []) console.error(`Note: ${hint}`);
    return;
  }

  if (command === "scan" || command === "format" || command === "check") {
    const absolute = resolve(target);
    const info = await stat(absolute);
    const cwd = info.isDirectory() ? absolute : dirname(absolute);
    const loaded = await loadConfig({ cwd });
    const candidates = info.isDirectory()
      ? await scanFiles({ cwd: absolute, ignore: loaded.config.ignore })
      : await scanFiles({ cwd, ignore: loaded.config.ignore }).then((all) =>
          all.includes(absolute) ? [absolute] : []
        );
    const resolved = await resolveFiles(
      candidates,
      adapters,
      loaded.config,
      cwd
    );

    if (command === "scan") {
      const files = [...resolved.byAdapter].flatMap(([adapter, files]) =>
        files.map((file) => ({ file, formatter: adapter.name }))
      );
      if (json)
        output({ path: absolute, files, issues: resolved.issues }, true);
      else {
        for (const item of files)
          console.log(
            `  ${extname(item.file).slice(1)} [${item.formatter}]  ${item.file}`
          );
        for (const issue of resolved.issues)
          console.error(
            `${issue.file ? issue.file + ": " : ""}${issue.message}`
          );
        console.log(
          `Found ${files.length} supported file(s); ${resolved.issues.length} issue(s) in ${absolute}`
        );
      }
      if (resolved.issues.length) process.exitCode = 1;
      return;
    }

    const result = await runResolved(resolved, {
      cwd,
      mode: command === "format" ? "write" : "check",
      concurrency: concurrencyValue,
      onProgress: progress
        ? (event) => {
            const prefix =
              event.status === "started"
                ? "Running"
                : event.status === "skipped"
                  ? "Skipped"
                  : event.status === "failed"
                    ? "Failed"
                    : "Completed";
            process.stderr.write(
              `[${event.completed}/${event.total}] ${prefix} ${event.adapter}\\n`
            );
          }
        : undefined,
    });
    reportResult(
      command,
      result,
      json,
      command === "check" && args.includes("--diff")
    );
    if (!result.success) process.exitCode = 1;
    return;
  }
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
