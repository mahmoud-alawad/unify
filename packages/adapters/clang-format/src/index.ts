import { readFile } from "node:fs/promises";
import {
  createUnifiedDiff,
  runProcess,
  type FormatterAdapter,
  type FormatOptions,
  type FormatResult,
} from "@unify/core";

export class ClangFormatAdapter implements FormatterAdapter {
  readonly name = "clang-format";
  readonly languages = ["c", "cpp"] as const;
  readonly extensions = [
    ".c",
    ".h",
    ".cc",
    ".cpp",
    ".cxx",
    ".hh",
    ".hpp",
    ".hxx",
  ] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (
        await runProcess("clang-format", ["--version"], {
          cwd,
          timeoutMs: 5_000,
        })
      ).code === 0
    );
  }

  async getVersion(cwd: string): Promise<string | null> {
    const result = await runProcess("clang-format", ["--version"], {
      cwd,
      timeoutMs: 5_000,
    });
    return result.code === 0
      ? (result.stdout || result.stderr).trim() || null
      : null;
  }

  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    return this.extensions.includes(
      file
        .slice(file.lastIndexOf("."))
        .toLowerCase() as (typeof this.extensions)[number]
    );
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
        result.errors.push({
          file,
          message: "clang-format execution cancelled.",
        });
        break;
      }
      if (checkOnly) {
        const original = await readFile(file, "utf8").catch(
          (error: unknown) => {
            result.success = false;
            result.errors.push({
              file,
              message: error instanceof Error ? error.message : String(error),
            });
            return null;
          }
        );
        if (original === null) continue;
        const outcome = await runProcess("clang-format", [file], options);
        if (outcome.aborted) {
          result.success = false;
          result.errors.push({
            file,
            message: "clang-format execution cancelled.",
          });
          break;
        }
        if (outcome.timedOut) {
          result.success = false;
          result.errors.push({
            file,
            message: `clang-format timed out after ${options.timeoutMs ?? 30_000} ms.`,
            code: "TIMEOUT",
          });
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
              details || `clang-format exited with code ${outcome.code}.`,
            code: outcome.code ?? undefined,
          });
          continue;
        }
        if (outcome.stdout === original) result.unchangedFiles.push(file);
        else {
          result.success = false;
          result.formattedFiles.push(file);
          const diff = createUnifiedDiff(file, original, outcome.stdout);
          if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
        }
      } else {
        const outcome = await runProcess("clang-format", ["-i", file], options);
        if (outcome.aborted) {
          result.success = false;
          result.errors.push({
            file,
            message: "clang-format execution cancelled.",
          });
          break;
        }
        if (outcome.timedOut) {
          result.success = false;
          result.errors.push({
            file,
            message: `clang-format timed out after ${options.timeoutMs ?? 30_000} ms.`,
            code: "TIMEOUT",
          });
          continue;
        }
        if (outcome.code === 0) result.formattedFiles.push(file);
        else {
          result.success = false;
          const details = [outcome.stderr.trim(), outcome.stdout.trim()]
            .filter(Boolean)
            .join("\n");
          result.errors.push({
            file,
            message:
              details || `clang-format exited with code ${outcome.code}.`,
            code: outcome.code ?? undefined,
          });
        }
      }
    }
    return result;
  }
}
