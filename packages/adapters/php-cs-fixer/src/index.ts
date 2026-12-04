import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import type { FormatterAdapter, FormatOptions, FormatResult } from "@ucf/core";

/** Delegates PHP formatting to the project's Composer-installed PHP-CS-Fixer. */
export class PhpCsFixerAdapter implements FormatterAdapter {
  readonly name = "php-cs-fixer";
  readonly languages = ["php"] as const;
  readonly extensions = [".php"] as const;

  private executable(cwd: string): string {
    return resolve(cwd, "vendor", "bin", "php-cs-fixer");
  }

  async isAvailable(cwd: string): Promise<boolean> {
    if (process.platform === "win32") return false;
    try { await access(this.executable(cwd)); return true; }
    catch { return false; }
  }

  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    return file.toLowerCase().endsWith(".php");
  }

  async format(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, false);
  }

  async check(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, true);
  }

  private async run(files: readonly string[], options: FormatOptions, checkOnly: boolean): Promise<FormatResult> {
    const result: FormatResult = { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
    if (files.length === 0) return result;
    if (process.platform === "win32") {
      result.success = false;
      result.errors.push({ message: "PHP-CS-Fixer Windows launcher support is not implemented yet." });
      return result;
    }

    const executable = this.executable(options.cwd);
    for (const file of files) {
      const args = ["fix"];
      if (checkOnly) args.push("--dry-run", "--diff");
      args.push(resolve(file));
      const outcome = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolvePromise) => {
        const child = spawn(executable, args, {
          cwd: options.cwd,
          shell: false,
          stdio: ["ignore", "pipe", "pipe"],
          signal: options.signal,
        });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
        child.on("error", (error) => resolvePromise({ code: null, stdout, stderr: error.message }));
        child.on("close", (code) => resolvePromise({ code, stdout, stderr }));
      });

      if (checkOnly && outcome.code === 8) {
        result.success = false;
        result.formattedFiles.push(file);
        continue;
      }
      if (outcome.code !== 0) {
        result.success = false;
        result.errors.push({
          file,
          message: outcome.code === null
            ? `Could not start PHP-CS-Fixer. Install it with "composer require --dev friendsofphp/php-cs-fixer". ${outcome.stderr.trim()}`
            : [outcome.stderr.trim(), outcome.stdout.trim()].filter(Boolean).join("\n") ||
              `PHP-CS-Fixer exited with code ${outcome.code}.`,
          code: outcome.code ?? undefined,
        });
        continue;
      }
      (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
    }
    return result;
  }
}
