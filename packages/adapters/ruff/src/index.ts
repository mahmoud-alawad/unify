import type { FormatterAdapter, FormatOptions, FormatResult } from "@unify/core";
import { runProcess } from "@unify/core";

export class RuffAdapter implements FormatterAdapter {
  readonly name = "ruff";
  readonly languages = ["python"] as const;
  readonly extensions = [".py", ".pyi"] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (await runProcess("ruff", ["--version"], { cwd, timeoutMs: 5_000 }))
        .code === 0
    );
  }
  async getVersion(cwd: string): Promise<string | null> {
    const result = await runProcess("ruff", ["--version"], {
      cwd,
      timeoutMs: 5_000,
    });
    return result.code === 0
      ? (result.stdout || result.stderr).trim() || null
      : null;
  }
  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    const normalized = file.toLowerCase();
    return normalized.endsWith(".py") || normalized.endsWith(".pyi");
  }
  async format(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult> {
    return this.run(files, options, false);
  }
  async check(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult> {
    return this.run(files, options, true);
  }

  private async run(
    files: readonly string[],
    options: FormatOptions,
    checkOnly: boolean
  ): Promise<FormatResult> {
    const result: FormatResult = {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    };
    for (const file of files) {
      if (options.signal?.aborted) {
        result.success = false;
        result.errors.push({ file, message: "Ruff execution cancelled." });
        break;
      }
      const args = checkOnly
        ? ["format", "--check", "--diff", file]
        : ["format", file];
      const outcome = await runProcess("ruff", args, options);
      if (outcome.aborted) {
        result.success = false;
        result.errors.push({ file, message: "Ruff execution cancelled." });
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({
          file,
          message: `Ruff timed out after ${options.timeoutMs ?? 30_000} ms.`,
          code: "TIMEOUT",
        });
        continue;
      }
      if (checkOnly && outcome.code === 1) {
        result.success = false;
        result.formattedFiles.push(file);
        if (outcome.stdout.trim())
          result.diffs = [
            ...(result.diffs ?? []),
            { file, diff: outcome.stdout },
          ];
        continue;
      }
      if (outcome.code !== 0) {
        result.success = false;
        const details = [outcome.stderr.trim(), outcome.stdout.trim()]
          .filter(Boolean)
          .join("\n");
        result.errors.push({
          file,
          message:
            outcome.code === null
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
