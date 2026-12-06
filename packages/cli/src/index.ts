#!/usr/bin/env node
import { extname, dirname, resolve } from "node:path";
import { stat, access } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import {
  FormatterRegistry, scanFiles, loadConfig, resolveFiles, runFormatters,
  type FormatterAdapter, type FormatResult, runProcess,
} from "@ucf/core";
import { PrettierAdapter } from "@ucf/adapter-prettier";
import { PhpCsFixerAdapter } from "@ucf/adapter-php-cs-fixer";
import { RustfmtAdapter } from "@ucf/adapter-rustfmt";
import { GofmtAdapter } from "@ucf/adapter-gofmt";
import { RuffAdapter } from "@ucf/adapter-ruff";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`Universal Code Formatter v${VERSION}

Usage:
  ucf <command> [path] [options]

Commands:
  init              Create a starter .ucfrc.json
  list              List registered formatter adapters
  languages         List languages and file types supported by adapters
  config [validate] Show or validate the active .ucfrc.json
  scan [path]       Detect supported files in a workspace
  format [path]     Format supported files in a workspace
  check [path]      Check whether supported files are formatted
  doctor            Check runtime prerequisites
  --version         Print version
  --help            Show this help

Options:
  --diff            Show formatting differences (check only)\n  --json            Print machine-readable JSON output
`);
}

async function supports(adapter: FormatterAdapter, file: string, cwd: string): Promise<boolean> {
  try {
    if (adapter.supportsFile) return await adapter.supportsFile(file, cwd);
    const extension = extname(file).toLowerCase();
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

function reportResult(command: "format" | "check", result: FormatResult, json: boolean, showDiff = false): void {
  if (json) {
    output({ command, success: result.success, formattedFiles: result.formattedFiles, unchangedFiles: result.unchangedFiles, errors: result.errors, ...(showDiff ? { diffs: result.diffs ?? [] } : {}) }, true);
    return;
  }
  if (command === "format") console.log(`Formatted ${result.formattedFiles.length} file(s); ${result.unchangedFiles.length} unchanged.`);
  else if (result.success) console.log(`All ${result.unchangedFiles.length} file(s) are formatted.`);
  else console.error(`Needs formatting: ${result.formattedFiles.length} file(s).`);
  for (const error of result.errors) console.error(`${error.file ? error.file + ": " : ""}${error.message}`);
  if (showDiff) {
    if (result.diffs?.length) for (const item of result.diffs) process.stdout.write(item.diff.endsWith("\n") ? item.diff : item.diff + "\n");
    else if (result.formattedFiles.length) console.error("One or more adapters reported files needing formatting but did not provide diff text.");
  }
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const json = rawArgs.includes("--json");
  const args = rawArgs.filter((item) => item !== "--json");
  const command = args[0] ?? "--help";
  const target = args.find((item) => !item.startsWith("-") && item !== command && item !== "validate") ?? ".";
  if (command === "--help" || command === "help") return printHelp();
  if (command === "--version" || command === "-v") { output(VERSION, json); return; }

  const registry = new FormatterRegistry();
  const prettier = new PrettierAdapter();
  const phpCsFixer = new PhpCsFixerAdapter();
  const rustfmt = new RustfmtAdapter();
  const gofmt = new GofmtAdapter();
  const ruff = new RuffAdapter();
  for (const adapter of [prettier, phpCsFixer, rustfmt, gofmt, ruff]) registry.register(adapter);
  const adapters = registry.list();

  if (command === "list") {
    const data = adapters.map((adapter) => ({ name: adapter.name, languages: adapter.languages, extensions: adapter.extensions, dynamicFileDetection: adapter.extensions.length === 0 }));
    if (json) output({ adapters: data }, true);
    else for (const item of data) console.log(`${item.name}  (${item.extensions.length ? item.extensions.join(", ") : "dynamic file detection"})`);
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
    else for (const item of data) console.log(`${item.formatter}: ${item.languages.length ? item.languages.join(", ") : "detected dynamically"}; ${item.extensions.length ? item.extensions.join(", ") : "file types detected dynamically"}`);
    return;
  }

  if (command === "config") {
    const loaded = await loadConfig({ cwd: process.cwd() });
    const data = { valid: true, path: loaded.path, config: loaded.config };
    if (json) output(data, true);
    else if (!loaded.path) console.log("No .ucfrc.json found. UCF is using its default configuration.");
    else {
      console.log(`Configuration: ${loaded.path}`);
      console.log(JSON.stringify(loaded.config, null, 2));
      if (args.includes("validate")) console.log("Configuration is valid.");
    }
    return;
  }

  if (command === "install") {
    const requested = args.find((item) => !item.startsWith("-") && item !== command);
    if (!requested) {
      console.error("Usage: ucf install <prettier|php-cs-fixer> [--yes]");
      process.exitCode = 2;
      return;
    }

    let executable: string;
    let installArgs: string[];
    let description: string;
    if (requested === "prettier") {
      const exists = async (path: string) => access(resolve(path)).then(() => true, () => false);
      if (await exists("pnpm-lock.yaml")) { executable = "pnpm"; installArgs = ["add", "-D", "prettier"]; }
      else if (await exists("yarn.lock")) { executable = "yarn"; installArgs = ["add", "--dev", "prettier"]; }
      else if (await exists("bun.lock") || await exists("bun.lockb")) { executable = "bun"; installArgs = ["add", "--dev", "prettier"]; }
      else { executable = "npm"; installArgs = ["install", "--save-dev", "prettier"]; }
      description = `Install Prettier as a project development dependency using ${executable}.`;
    } else if (requested === "php-cs-fixer") {
      executable = "composer";
      installArgs = ["require", "--dev", "friendsofphp/php-cs-fixer"];
      description = "Install PHP-CS-Fixer as a Composer development dependency.";
    } else {
      console.error(`UCF cannot install '${requested}' automatically yet. Install it with its official package manager and ensure it is available to the project.`);
      process.exitCode = 2;
      return;
    }

    if (!args.includes("--yes")) {
      if (!stdin.isTTY || !stdout.isTTY) {
        console.error("Installation requires confirmation. Re-run interactively or pass --yes to explicitly approve it.");
        process.exitCode = 2;
        return;
      }
      const rl = createInterface({ input: stdin, output: stdout });
      let answer = "";
      try { answer = await rl.question(`${description}\nRun: ${executable} ${installArgs.join(" ")}\nContinue? [y/N] `); }
      finally { rl.close(); }
      if (!["y", "yes"].includes(answer.trim().toLowerCase())) {
        console.log("Installation cancelled.");
        return;
      }
    }

    console.log(`Installing ${requested}...`);
    const result = await runProcess(executable, installArgs, { cwd: process.cwd(), timeoutMs: 10 * 60 * 1000 });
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
    const checks = [
      { name: "Node.js", available: true, version: process.version },
      { name: "Prettier", available: await prettier.isAvailable(process.cwd()) },
      { name: "PHP-CS-Fixer", available: await phpCsFixer.isAvailable(process.cwd()), optional: true },
      { name: "rustfmt", available: await rustfmt.isAvailable(process.cwd()), optional: true },
      { name: "gofmt", available: await gofmt.isAvailable(process.cwd()), optional: true },
      { name: "Ruff", available: await ruff.isAvailable(process.cwd()), optional: true },
    ];
    const loaded = await loadConfig({ cwd: process.cwd() });
    const report = { platform: process.platform, architecture: process.arch, configPath: loaded.path, checks,
      optionalPrettierPlugins: ["@prettier/plugin-xml", "@zackad/prettier-plugin-twig", "@shufo/prettier-plugin-blade"] };
    if (json) output(report, true);
    else {
      console.log("UCF runtime");
      console.log(`  Node.js: ${process.version}`);
      console.log(`  Platform: ${process.platform} ${process.arch}`);
      console.log(`  Config: ${loaded.path ?? "not found (using defaults)"}`);
      for (const check of checks.slice(1)) console.log(`  ${check.name}: ${check.available ? "available" : "not found" + (check.optional ? " (optional)" : "")}`);
      console.log("  Optional Prettier plugins: " + report.optionalPrettierPlugins.join(", "));
    }
    return;
  }

  if (command === "init") {
    const { writeFile, access } = await import("node:fs/promises");
    const path = resolve(".ucfrc.json");
    try { await access(path); console.error("A .ucfrc.json file already exists."); process.exitCode = 1; return; }
    catch { /* Create starter configuration. */ }
    const config = {
      languages: {
        html: { formatter: "prettier" }, css: { formatter: "prettier" },
        scss: { formatter: "prettier" }, javascript: { formatter: "prettier" },
        typescript: { formatter: "prettier" }, svg: { formatter: "prettier" },
        json: { formatter: "prettier" }, twig: { formatter: "prettier" },
        blade: { formatter: "prettier" }, php: { formatter: "php-cs-fixer" },
        rust: { formatter: "rustfmt" }, go: { formatter: "gofmt" },
        python: { formatter: "ruff" },
      },
      ignore: ["node_modules/**", "vendor/**", "dist/**", "build/**"],
    };
    await writeFile(path, JSON.stringify(config, null, 2) + "\n", "utf8");
    output(json ? { created: path } : "Created .ucfrc.json", json);
    return;
  }

  if (command === "scan" || command === "format" || command === "check") {
    const absolute = resolve(target);
    const info = await stat(absolute);
    const cwd = info.isDirectory() ? absolute : dirname(absolute);
    const loaded = await loadConfig({ cwd });
    const candidates = info.isDirectory()
      ? await scanFiles({ cwd: absolute, ignore: loaded.config.ignore })
      : await scanFiles({ cwd, ignore: loaded.config.ignore }).then((all) => all.includes(absolute) ? [absolute] : []);
    const resolved = await resolveFiles(candidates, adapters, loaded.config, cwd);

    if (command === "scan") {
      const files = [...resolved.byAdapter].flatMap(([adapter, files]) => files.map((file) => ({ file, formatter: adapter.name })));
      if (json) output({ path: absolute, files, issues: resolved.issues }, true);
      else {
        for (const item of files) console.log(`  ${extname(item.file).slice(1)} [${item.formatter}]  ${item.file}`);
        for (const issue of resolved.issues) console.error(`${issue.file ? issue.file + ": " : ""}${issue.message}`);
        console.log(`Found ${files.length} supported file(s); ${resolved.issues.length} issue(s) in ${absolute}`);
      }
      if (resolved.issues.length) process.exitCode = 1;
      return;
    }

    const result = await runFormatters(resolved.byAdapter, { cwd, mode: command === "format" ? "write" : "check" }, resolved.issues);
    reportResult(command, result, json, command === "check" && args.includes("--diff"));
    if (!result.success) process.exitCode = 1;
    return;
  }
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
