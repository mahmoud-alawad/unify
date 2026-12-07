import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createUnifiedDiff, type FormatterAdapter, type FormatterRange, type FormatOptions, type FormatResult } from "@ucf/core";

type PrettierApi = {
  format(source: string, options: Record<string, unknown>): Promise<string>;
  resolveConfig?(filePath: string, options?: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  getFileInfo(filePath: string, options?: Record<string, unknown>): Promise<{ inferredParser: string | null; ignored: boolean }>;
  version?: string;
};

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error("Prettier operation cancelled.");
    error.name = "AbortError";
    throw error;
  }
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(`Prettier operation timed out after ${timeoutMs} ms.`);
          error.name = "TimeoutError";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function extensionOf(file: string): string {
  const lower = file.toLowerCase();
  if (lower.endsWith(".blade.php")) return ".blade.php";
  return lower.slice(lower.lastIndexOf("."));
}

function pluginFor(file: string): string | undefined {
  const extension = extensionOf(file);
  if (extension === ".svg") return "@prettier/plugin-xml";
  if (extension === ".twig") return "@zackad/prettier-plugin-twig";
  if (extension === ".blade.php") return "@shufo/prettier-plugin-blade";
  return undefined;
}

/**
 * Uses the project's own Prettier installation and configuration.
 * Twig and Blade are supported through their optional community plugins.
 */
export class PrettierAdapter implements FormatterAdapter {
  readonly name = "prettier";
  /** Empty means language support is delegated to Prettier parser discovery. */
  readonly languages: readonly string[] = [];
  /** Empty means file support is discovered from the installed Prettier parsers. */
  readonly extensions: readonly string[] = [];

  private resolveFromProject(cwd: string) {
    return createRequire(resolve(cwd, "package.json"));
  }

  async isAvailable(cwd: string): Promise<boolean> {
    try {
      this.resolveFromProject(cwd).resolve("prettier");
      return true;
    } catch {
      return false;
    }
  }

  async getVersion(cwd: string): Promise<string | null> {
    try { return (await this.loadPrettier(cwd)).version ?? null; } catch { return null; }
  }

  private async loadPrettier(cwd: string): Promise<PrettierApi> {
    const requireFromProject = this.resolveFromProject(cwd);
    let entry: string;
    try {
      entry = requireFromProject.resolve("prettier");
    } catch {
      throw new Error('Prettier is not installed in this project. Install it with "pnpm add -D prettier" (or your package manager).');
    }
    const loaded = await import(pathToFileURL(entry).href) as { default?: PrettierApi } & PrettierApi;
    return loaded.default ?? loaded;
  }

  private async loadPlugin(name: string, cwd: string): Promise<unknown> {
    const requireFromProject = this.resolveFromProject(cwd);
    try {
      const entry = requireFromProject.resolve(name);
      const loaded = await import(pathToFileURL(entry).href) as { default?: unknown };
      return loaded.default ?? loaded;
    } catch {
      throw new Error(`The file requires the optional plugin "${name}". Install it with your package manager, for example: pnpm add -D ${name}`);
    }
  }

  async supportsFile(file: string, cwd: string): Promise<boolean> {
    const prettier = await this.loadPrettier(cwd);
    const config = await prettier.resolveConfig?.(file, { editorconfig: true }) ?? {};
    const pluginName = pluginFor(file);
    const plugins = pluginName ? [await this.loadPlugin(pluginName, cwd)] : [];
    const configuredPlugins = Array.isArray(config.plugins) ? config.plugins : [];
    const info = await prettier.getFileInfo(file, {
      resolveConfig: true,
      plugins: [...configuredPlugins, ...plugins],
    });
    return !info.ignored && info.inferredParser !== null;
  }

  async formatRange(file: string, range: FormatterRange, options: FormatOptions): Promise<FormatResult> {
    const result: FormatResult = { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
    try {
      assertNotAborted(options.signal);
      const prettier = await this.loadPrettier(options.cwd);
      const pluginName = pluginFor(file);
      const plugins = pluginName ? [await this.loadPlugin(pluginName, options.cwd)] : [];
      const source = await readFile(file, "utf8");
      const config = await prettier.resolveConfig?.(file, { editorconfig: true }) ?? {};
      const configuredPlugins = Array.isArray(config.plugins) ? config.plugins : [];
      const formatted = await withTimeout(prettier.format(source, {
        ...config, filepath: file, plugins: [...configuredPlugins, ...plugins],
        rangeStart: range.startOffset, rangeEnd: range.endOffset,
      }), options.timeoutMs ?? 30_000);
      assertNotAborted(options.signal);
      if (formatted === source) result.unchangedFiles.push(file);
      else {
        await writeFile(file, formatted, "utf8");
        result.formattedFiles.push(file);
      }
    } catch (error) {
      result.success = false;
      result.errors.push({
        file, message: error instanceof Error ? error.message : String(error),
        code: error instanceof Error && error.name === "TimeoutError" ? "TIMEOUT" : undefined,
      });
    }
    return result;
  }

  async format(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, true);
  }

  async check(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, false);
  }

  private async run(
    files: readonly string[],
    options: FormatOptions,
    write: boolean,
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
        errors: [{ message: error instanceof Error ? error.message : String(error) }],
      };
    }

    for (const file of files) {
      try {
        assertNotAborted(options.signal);
        const pluginName = pluginFor(file);
        const plugins = pluginName ? [await this.loadPlugin(pluginName, options.cwd)] : [];
        const source = await readFile(file, "utf8");
        const config = await prettier.resolveConfig?.(file, { editorconfig: true }) ?? {};
        const configuredPlugins = Array.isArray(config.plugins) ? config.plugins : [];
        const output = await withTimeout(prettier.format(source, {
          ...config,
          filepath: file,
          plugins: [...configuredPlugins, ...plugins],
        }), options.timeoutMs ?? 30_000);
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
          code: error instanceof Error && error.name === "TimeoutError" ? "TIMEOUT" : undefined,
        });
        if (error instanceof Error && error.name === "AbortError") break;
      }
    }

    return result;
  }
}

