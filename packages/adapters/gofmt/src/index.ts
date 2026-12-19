import type { FormatterAdapter, FormatOptions, FormatResult } from "@unify/core";
import { runProcess } from "@unify/core";

export class GofmtAdapter implements FormatterAdapter {
  readonly name = "gofmt";
  readonly languages = ["go"] as const;
  readonly extensions = [".go"] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    const outcome = await runProcess("gofmt", ["-h"], {
      cwd,
      timeoutMs: 5_000,
    });
    return (
      outcome.code === 0 ||
      (outcome.code === 2 &&
        /usage:\s*gofmt/i.test(outcome.stderr + outcome.stdout))
    );
  }
  async getVersion(cwd: string): Promise<string | null> {
    const result = await runProcess("go", ["version"], {
      cwd,
      timeoutMs: 5_000,
    });
    return result.code === 0
      ? (result.stdout || result.stderr).trim() || null
      : null;
  }
  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    return file.toLowerCase().endsWith(".go");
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
        result.errors.push({ file, message: "gofmt execution cancelled." });
        break;
      }
      const outcome = await runProcess(
        "gofmt",
        checkOnly ? ["-d", file] : ["-w", file],
        options
      );
      if (outcome.aborted) {
        result.success = false;
        result.errors.push({ file, message: "gofmt execution cancelled." });
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({
          file,
          message: `gofmt timed out after ${options.timeoutMs ?? 30_000} ms.`,
          code: "TIMEOUT",
        });
        continue;
      }
      if (outcome.code === 0) {
        if (checkOnly && outcome.stdout.trim()) {
          result.success = false;
          result.formattedFiles.push(file);
          result.diffs = [
            ...(result.diffs ?? []),
            { file, diff: outcome.stdout },
          ];
        } else
          (checkOnly ? result.unchangedFiles : result.formattedFiles).push(
            file
          );
        continue;
      }
      result.success = false;
      const details = [outcome.stderr.trim(), outcome.stdout.trim()]
        .filter(Boolean)
        .join("\n");
      result.errors.push({
        file,
        message:
          outcome.code === null
            ? `Could not start gofmt. Install the Go toolchain or make gofmt available on PATH. ${details}`
            : details || `gofmt exited with code ${outcome.code}.`,
        code: outcome.code ?? undefined,
      });
    }
    return result;
  }
}
