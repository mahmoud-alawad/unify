import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import type { FormatterAdapter, FormatOptions, FormatResult } from "@ucf/core";

/**
 * Delegates PHP formatting to the project's Composer-installed PHP-CS-Fixer.
 * UCF never downloads PHP, Composer, or PHP-CS-Fixer.
 */
export class PhpCsFixerAdapter implements FormatterAdapter {
  readonly name = "php-cs-fixer";
  readonly languages = ["php"] as const;
  readonly extensions = [".php"] as const;

  private async executable(cwd: string): Promise<string> {
    const local = resolve(cwd, "vendor", "bin", "php-cs-fixer");
    if (process.platform === "win32") {
      const windowsLocal = local + ".bat";
      try {
        await access(windowsLocal);
        throw new Error("PHP-CS-Fixer's Windows .bat launcher is not supported yet; invoke UCF from a POSIX-compatible environment.");
      } catch (error) {
        if (error instanceof Error && error.message.includes("Windows .bat")) throw error;
      }
    }
    try {
      await access(local);
      return local;
    } catch {
      return "php-cs-fixer";
    }
  }

  async isAvailable(cwd: string): Promise<boolean> {
    if (process.platform === "win32") return false;
    try {
      const local = resolve(cwd, "vendor", "bin", "php-cs-fixer");
      await access(local);
      return true;
    } catch {
      return false;
    }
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

  private async run(
    files: readonly string[],
    options: FormatOptions,
    checkOnly: boolean,
  ): Promise<FormatResult> {
    const result: FormatResult = {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    };
    if (files.length === 0) return result;

    let executable: string;
    try {
      executable = await this.executable(options.cwd);
    } catch (error) {
      return {
        ...result,
        success: false,
        errors: [{ message: error instanceof Error ? error.message : String(error) }],
      };
    }

    const args = ["fix", "--path-mode=intersection"];
    if (checkOnly) args.push("--dry-run", "--diff");
    args.push(...files.map((file) => resolve(file)));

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

    if (outcome.code === null || (outcome.code !== 0 && outcome.code !== 8)) {
      result.success = false;
      result.errors.push({
        message: [outcome.stderr.trim(), outcome.stdout.trim()].filter(Boolean).join("\n")
          || (outcome.code === null
            ? 'Could not start PHP-CS-Fixer. Install it with "composer require --dev friendsofphp/php-cs-fixer".'
            : `PHP-CS-Fixer exited with code ${outcome.code}.`),
        code: outcome.code ?? undefined,
      });
      return result;
    }

    if (checkOnly && outcome.code === 8) {
      result.success = false;
      result.formattedFiles.push(...files);
    } else {
      (checkOnly ? result.unchangedFiles : result.formattedFiles).push(...files);
    }
    return result;
  }
}
