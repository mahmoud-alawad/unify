import { access } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { FormatterAdapter, FormatOptions, FormatResult } from "@ucf/core";
import { runProcess } from "@ucf/core";

export class PhpCsFixerAdapter implements FormatterAdapter {
  readonly name = "php-cs-fixer";
  readonly languages = ["php"] as const;
  readonly extensions = [".php"] as const;

  private async findScript(cwd: string): Promise<string | null> {
    let current = resolve(cwd);
    while (true) {
      const candidate = resolve(current, "vendor", "bin", "php-cs-fixer");
      try { await access(candidate); return candidate; } catch { /* Continue to the parent project directory. */ }
      const parent = dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }

  async isAvailable(cwd: string): Promise<boolean> {
    if (!(await this.findScript(cwd))) return false;
    if (process.platform !== "win32") return true;
    return (await runProcess("php", ["--version"], { cwd, timeoutMs: 5_000 })).code === 0;
  }

  async getVersion(cwd: string): Promise<string | null> {
    const script = await this.findScript(cwd);
    if (!script) return null;
    const outcome = process.platform === "win32"
      ? await runProcess("php", [script, "--version"], { cwd, timeoutMs: 5_000 })
      : await runProcess(script, ["--version"], { cwd, timeoutMs: 5_000 });
    return outcome.code === 0 ? (outcome.stdout || outcome.stderr).trim().split(/\r?\n/)[0] || null : null;
  }

  async supportsFile(file: string, _cwd: string): Promise<boolean> { return file.toLowerCase().endsWith(".php"); }
  async format(files: readonly string[], options: FormatOptions): Promise<FormatResult> { return this.run(files, options, false); }
  async check(files: readonly string[], options: FormatOptions): Promise<FormatResult> { return this.run(files, options, true); }

  private async run(files: readonly string[], options: FormatOptions, checkOnly: boolean): Promise<FormatResult> {
    const result: FormatResult = { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
    if (!files.length) return result;

    const script = await this.findScript(options.cwd);
    if (!script) {
      return {
        ...result,
        success: false,
        errors: [{ message: 'Could not start PHP-CS-Fixer because its project executable is missing. Install it with "composer require --dev friendsofphp/php-cs-fixer".' }],
      };
    }

    const windows = process.platform === "win32";
    const command = windows ? "php" : script;
    for (const file of files) {
      if (options.signal?.aborted) {
        result.success = false;
        result.errors.push({ file, message: "PHP-CS-Fixer execution cancelled." });
        break;
      }
      const args = windows ? [script, "fix"] : ["fix"];
      if (checkOnly) args.push("--dry-run", "--diff");
      args.push(resolve(options.cwd, file));
      const outcome = await runProcess(command, args, options);
      if (outcome.aborted) {
        result.success = false;
        result.errors.push({ file, message: "PHP-CS-Fixer execution cancelled." });
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({ file, message: `PHP-CS-Fixer timed out after ${options.timeoutMs ?? 30_000} ms.`, code: "TIMEOUT" });
        continue;
      }
      if (checkOnly && outcome.code === 8) {
        result.success = false;
        result.formattedFiles.push(file);
        const diff = [outcome.stdout.trim(), outcome.stderr.trim()].filter(Boolean).join("\n");
        if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
        continue;
      }
      if (outcome.code !== 0) {
        result.success = false;
        const details = [outcome.stderr.trim(), outcome.stdout.trim()].filter(Boolean).join("\n");
        result.errors.push({ file, message: outcome.code === null
          ? `Could not start PHP-CS-Fixer. Ensure PHP is installed and the project dependency exists. ${details}`
          : details || `PHP-CS-Fixer exited with code ${outcome.code}.`, code: outcome.code ?? undefined });
        continue;
      }
      (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
    }
    return result;
  }
}
