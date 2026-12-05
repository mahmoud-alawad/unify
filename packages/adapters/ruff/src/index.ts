import { spawn } from "node:child_process";
import type { FormatterAdapter, FormatOptions, FormatResult } from "@ucf/core";

/** Delegates Python formatting to Ruff's formatter. */
export class RuffAdapter implements FormatterAdapter {
  readonly name = "ruff";
  readonly languages = ["python"] as const;
  readonly extensions = [".py", ".pyi"] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    const outcome = await this.execute(["--version"], cwd);
    return outcome.code === 0;
  }

  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    const normalized = file.toLowerCase();
    return normalized.endsWith(".py") || normalized.endsWith(".pyi");
  }

  async format(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, false);
  }

  async check(files: readonly string[], options: FormatOptions): Promise<FormatResult> {
    return this.run(files, options, true);
  }

  private execute(
    args: string[],
    cwd: string,
    signal?: AbortSignal,
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolvePromise) => {
      const child = spawn("ruff", args, {
        cwd,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
        signal,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
      child.on("error", (error) => resolvePromise({ code: null, stdout, stderr: error.message }));
      child.on("close", (code) => resolvePromise({ code, stdout, stderr }));
    });
  }

  private async run(files: readonly string[], options: FormatOptions, checkOnly: boolean): Promise<FormatResult> {
    const result: FormatResult = { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
    for (const file of files) {
      const args = checkOnly ? ["format", "--check", file] : ["format", file];
      const outcome = await this.execute(args, options.cwd, options.signal);

      if (checkOnly && outcome.code === 1) {
        result.success = false;
        result.formattedFiles.push(file);
        continue;
      }
      if (outcome.code !== 0) {
        result.success = false;
        const details = [outcome.stderr.trim(), outcome.stdout.trim()].filter(Boolean).join("\n");
        result.errors.push({
          file,
          message: outcome.code === null
            ? `Could not start Ruff. Install it with your Python environment's package manager or make ruff available on PATH. ${details}`
            : details || `ruff format exited with code ${outcome.code}.`,
          code: outcome.code ?? undefined,
        });
        continue;
      }
      (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
    }
    return result;
  }
}
