import { access, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createUnifiedDiff,
  fileExtension,
  type FormatterAdapter,
  type FormatterRange,
  type FormatOptions,
  type FormatResult,
  runProcess,
} from "@ucf/core";

type PrettierApi = {
  format(source: string, options: Record<string, unknown>): Promise<string>;
  resolveConfig?(
    filePath: string,
    options?: Record<string, unknown>
  ): Promise<Record<string, unknown> | null>;
  getFileInfo(
    filePath: string,
    options?: Record<string, unknown>
  ): Promise<{ inferredParser: string | null; ignored: boolean }>;
  version?: string;
};

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error("Prettier operation cancelled.");
    error.name = "AbortError";
    throw error;
  }
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(
            `Prettier operation timed out after ${timeoutMs} ms.`
          );
          error.name = "TimeoutError";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
const XML_EXTENSIONS = new Set([
  ".xml",
  ".svg",
  ".xsd",
  ".xsl",
  ".xslt",
  ".wsdl",
  ".plist",
  ".rss",
  ".atom",
  ".csproj",
  ".props",
  ".targets",
]);

function pluginCandidatesFor(file: string): string[] {
  const extension = fileExtension(file);
  if (XML_EXTENSIONS.has(extension)) return ["@prettier/plugin-xml"];
  if (extension === ".twig") return ["@zackad/prettier-plugin-twig"];
  if (extension === ".blade.php")
    return ["@shufo/prettier-plugin-blade", "prettier-plugin-blade"];
  return [];
}

/** Nearest `name` in `directory` or a parent; Prettier's API does not look for .prettierignore on its own. */
async function findUp(directory: string, name: string): Promise<string | null> {
  for (let current = directory; ; current = dirname(current)) {
    const candidate = join(current, name);
    if (
      await access(candidate).then(
        () => true,
        () => false
      )
    )
      return candidate;
    if (dirname(current) === current) return null;
  }
}

let npmGlobalRoot: Promise<string[]> | undefined;

/** Ask npm where global packages live; slow (spawns a process), so cached and used last. */
function npmGlobalRoots(): Promise<string[]> {
  npmGlobalRoot ??= runProcess(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["root", "-g"],
    { cwd: homedir(), timeoutMs: 10_000 }
  ).then((outcome) =>
    outcome.code === 0 && outcome.stdout.trim() ? [outcome.stdout.trim()] : []
  );
  return npmGlobalRoot;
}

/** Well-known global `node_modules` locations, derived from the environment without spawning anything. */
function globalNodeModules(): string[] {
  const env = process.env;
  const home = homedir();
  const prefixes = [env.npm_config_prefix, env.PREFIX].filter(
    (item): item is string => !!item
  );
  return [
    ...(env.NODE_PATH ?? "").split(delimiter).filter(Boolean),
    ...prefixes.map((prefix) =>
      process.platform === "win32"
        ? join(prefix, "node_modules")
        : join(prefix, "lib", "node_modules")
    ),
    ...(env.NVM_BIN ? [join(env.NVM_BIN, "..", "lib", "node_modules")] : []),
    ...(env.PNPM_HOME
      ? [join(env.PNPM_HOME, "global", "5", "node_modules")]
      : []),
    ...(env.APPDATA ? [join(env.APPDATA, "npm", "node_modules")] : []),
    join(home, ".npm-global", "lib", "node_modules"),
    "/usr/local/lib/node_modules",
    "/usr/lib/node_modules",
    "/opt/homebrew/lib/node_modules",
  ];
}

/**
 * Uses the project's own Prettier installation and configuration, falling back to a shared install when configured.
 * Twig and Blade are supported through their optional community plugins.
 */
export class PrettierAdapter implements FormatterAdapter {
  readonly name = "prettier";
  /** Empty means language support is delegated to Prettier parser discovery. */
  readonly languages: readonly string[] = [];
  /**
   * Mainstream extensions Prettier formats out of the box (see `src/language-*\/languages.evaluate.js`
   * in the Prettier repo), plus those handled through the optional plugins. Informational only:
   * `supportsFile` still decides per file from the installed Prettier and its config.
   */
  readonly extensions: readonly string[] = [
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".json",
    ".jsonc",
    ".json5",
    ".css",
    ".scss",
    ".less",
    ".pcss",
    ".postcss",
    ".html",
    ".htm",
    ".vue",
    ".hbs",
    ".handlebars",
    ".mjml",
    ".md",
    ".markdown",
    ".mdx",
    ".yaml",
    ".yml",
    ".graphql",
    ".gql",
    ".graphqls",
    ...XML_EXTENSIONS,
    ".twig",
    ".blade.php",
  ];

  /**
   * @param fallbackDirs Directories whose `node_modules` may provide Prettier when the project has none
   * (for example the VS Code Prettier extension's install directory). Evaluated lazily on each lookup.
   */
  constructor(private readonly fallbackDirs: () => string[] = () => []) {}

  private resolveFromProject(cwd: string) {
    return createRequire(resolve(cwd, "package.json"));
  }

  private resolveFrom(
    name: string,
    bases: readonly string[]
  ): string | undefined {
    for (const base of bases) {
      try {
        return this.resolveFromProject(base).resolve(name);
      } catch {
        // try next location
      }
    }
    return undefined;
  }

  private async resolveGlobal(name: string): Promise<string | undefined> {
    return (
      this.resolveFrom(name, globalNodeModules()) ??
      this.resolveFrom(name, await npmGlobalRoots())
    );
  }

  private async resolvePrettier(cwd: string): Promise<string | undefined> {
    return (
      this.resolveFrom("prettier", [cwd, ...this.fallbackDirs()]) ??
      (await this.resolveGlobal("prettier"))
    );
  }

  async isAvailable(cwd: string): Promise<boolean> {
    return (await this.resolvePrettier(cwd)) !== undefined;
  }

  async getVersion(cwd: string): Promise<string | null> {
    try {
      return (await this.loadPrettier(cwd)).version ?? null;
    } catch {
      return null;
    }
  }

  private async loadPrettier(cwd: string): Promise<PrettierApi> {
    const entry = await this.resolvePrettier(cwd);
    if (!entry) {
      throw new Error(
        'Prettier is not installed in this project or globally. Install it with "pnpm add -D prettier" (or your package manager).'
      );
    }
    const loaded = (await import(pathToFileURL(entry).href)) as {
      default?: PrettierApi;
    } & PrettierApi;
    return loaded.default ?? loaded;
  }

  private async loadPlugin(
    name: string,
    cwd: string,
    file?: string
  ): Promise<unknown> {
    // Prettier resolves string plugins from process.cwd(), which is wrong when UCF runs
    // inside an editor host. Resolve from the file's project instead.
    const bases = [...(file ? [dirname(resolve(cwd, file))] : []), cwd];
    const entry =
      this.resolveFrom(name, bases) ?? (await this.resolveGlobal(name));
    if (entry) {
      const loaded = (await import(pathToFileURL(entry).href)) as {
        default?: unknown;
      };
      return loaded.default ?? loaded;
    }
    throw new Error(
      `The file requires the plugin "${name}". Install it in the project or globally, for example: pnpm add -D ${name}`
    );
  }

  /** Plugins from the Prettier config (resolved from the project) plus the built-in optional one for this file type. */
  private async pluginsFor(
    config: Record<string, unknown>,
    file: string,
    cwd: string
  ): Promise<unknown[]> {
    const configured = Array.isArray(config.plugins)
      ? (config.plugins as unknown[])
      : [];
    const names = new Set(
      configured.filter((item): item is string => typeof item === "string")
    );
    const candidates = pluginCandidatesFor(file);
    const entries: unknown[] = await Promise.all(
      configured.map((item) =>
        typeof item === "string" ? this.loadPlugin(item, cwd, file) : item
      )
    );
    if (candidates.length && !candidates.some((name) => names.has(name))) {
      let failure: unknown;
      for (const name of candidates) {
        try {
          entries.push(await this.loadPlugin(name, cwd, file));
          return entries;
        } catch (error) {
          failure = error;
        }
      }
      throw failure;
    }
    return entries;
  }

  private async fileInfo(file: string, cwd: string) {
    const prettier = await this.loadPrettier(cwd);
    const config =
      (await prettier.resolveConfig?.(file, { editorconfig: true })) ?? {};
    const ignorePath = await findUp(
      dirname(resolve(cwd, file)),
      ".prettierignore"
    );
    return prettier.getFileInfo(file, {
      resolveConfig: true,
      plugins: await this.pluginsFor(config, file, cwd),
      ...(ignorePath ? { ignorePath } : {}),
    });
  }

  async supportsFile(file: string, cwd: string): Promise<boolean> {
    const info = await this.fileInfo(file, cwd);
    return !info.ignored && info.inferredParser !== null;
  }

  async isIgnored(file: string, cwd: string): Promise<boolean> {
    return (await this.fileInfo(file, cwd)).ignored;
  }

  async formatRange(
    file: string,
    range: FormatterRange,
    options: FormatOptions
  ): Promise<FormatResult> {
    const result: FormatResult = {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    };
    try {
      assertNotAborted(options.signal);
      const prettier = await this.loadPrettier(options.cwd);
      const source = await readFile(file, "utf8");
      const config =
        (await prettier.resolveConfig?.(file, { editorconfig: true })) ?? {};
      const formatted = await withTimeout(
        prettier.format(source, {
          ...config,
          filepath: file,
          plugins: await this.pluginsFor(config, file, options.cwd),
          rangeStart: range.startOffset,
          rangeEnd: range.endOffset,
        }),
        options.timeoutMs ?? 30_000
      );
      assertNotAborted(options.signal);
      if (formatted === source) result.unchangedFiles.push(file);
      else {
        await writeFile(file, formatted, "utf8");
        result.formattedFiles.push(file);
      }
    } catch (error) {
      result.success = false;
      result.errors.push({
        file,
        message: error instanceof Error ? error.message : String(error),
        code:
          error instanceof Error && error.name === "TimeoutError"
            ? "TIMEOUT"
            : undefined,
      });
    }
    return result;
  }

  async format(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult> {
    return this.run(files, options, true);
  }

  async check(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult> {
    return this.run(files, options, false);
  }

  private async run(
    files: readonly string[],
    options: FormatOptions,
    write: boolean
  ): Promise<FormatResult> {
    const result: FormatResult = {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    };

    let prettier: PrettierApi;
    try {
      prettier = await this.loadPrettier(options.cwd);
    } catch (error) {
      return {
        ...result,
        success: false,
        errors: [
          { message: error instanceof Error ? error.message : String(error) },
        ],
      };
    }

    for (const file of files) {
      try {
        assertNotAborted(options.signal);
        const source = await readFile(file, "utf8");
        const config =
          (await prettier.resolveConfig?.(file, { editorconfig: true })) ?? {};
        const output = await withTimeout(
          prettier.format(source, {
            ...config,
            filepath: file,
            plugins: await this.pluginsFor(config, file, options.cwd),
          }),
          options.timeoutMs ?? 30_000
        );
        assertNotAborted(options.signal);

        if (output === source) {
          result.unchangedFiles.push(file);
        } else if (write) {
          await writeFile(file, output, "utf8");
          result.formattedFiles.push(file);
        } else {
          result.formattedFiles.push(file);
          result.success = false;
          const diff = createUnifiedDiff(file, source, output);
          if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
        }
      } catch (error) {
        result.success = false;
        result.errors.push({
          file,
          message: error instanceof Error ? error.message : String(error),
          code:
            error instanceof Error && error.name === "TimeoutError"
              ? "TIMEOUT"
              : undefined,
        });
        if (error instanceof Error && error.name === "AbortError") break;
      }
    }

    return result;
  }
}
