import { readFile } from "node:fs/promises";
import {
  createUnifiedDiff,
  javaExecutable,
  runProcess,
  type FormatterAdapter,
  type FormatterRange,
  type FormatOptions,
  type FormatResult,
} from "@unify/core";

export class JavaAdapter implements FormatterAdapter {
  readonly name = "google-java-format";
  readonly languages = ["java"] as const;
  readonly extensions = [".java"] as const;
  /** Overrides are for tests; by default the tool is resolved from the environment on every call. */
  constructor(
    private readonly executableOverride?: string,
    private readonly prefixArgsOverride?: readonly string[]
  ) {}

  private get executable(): string {
    return (
      this.executableOverride ??
      (process.env.GOOGLE_JAVA_FORMAT_JAR
        ? javaExecutable()
        : "google-java-format")
    );
  }

  private get prefixArgs(): readonly string[] {
    return (
      this.prefixArgsOverride ??
      (process.env.GOOGLE_JAVA_FORMAT_JAR
        ? ["-jar", process.env.GOOGLE_JAVA_FORMAT_JAR]
        : [])
    );
  }

  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (
        await runProcess(this.executable, [...this.prefixArgs, "--version"], {
          cwd,
          timeoutMs: 5_000,
        })
      ).code === 0
    );
  }
  async getVersion(cwd: string): Promise<string | null> {
    const result = await runProcess(
      this.executable,
      [...this.prefixArgs, "--version"],
      { cwd, timeoutMs: 5_000 }
    );
    return result.code === 0
      ? (result.stdout || result.stderr).trim() || null
      : null;
  }
  async supportsFile(file: string): Promise<boolean> {
    return file.toLowerCase().endsWith(".java");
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
    if (range.startOffset < 0 || range.endOffset < range.startOffset) {
      return {
        ...result,
        success: false,
        errors: [{ file, message: "Invalid formatting range." }],
      };
    }
    if (options.signal?.aborted) {
      return {
        ...result,
        success: false,
        errors: [{ file, message: "google-java-format execution cancelled." }],
      };
    }
    const outcome = await runProcess(
      this.executable,
      [
        ...this.prefixArgs,
        "--offset",
        String(range.startOffset),
        "--length",
        String(range.endOffset - range.startOffset),
        "--replace",
        file,
      ],
      options
    );
    if (outcome.aborted) {
      result.success = false;
      result.errors.push({
        file,
        message: "google-java-format execution cancelled.",
      });
    } else if (outcome.timedOut) {
      result.success = false;
      result.errors.push({
        file,
        message: `google-java-format timed out after ${options.timeoutMs ?? 30_000} ms.`,
        code: "TIMEOUT",
      });
    } else if (outcome.code !== 0) {
      result.success = false;
      const details = [outcome.stderr.trim(), outcome.stdout.trim()]
        .filter(Boolean)
        .join("\n");
      result.errors.push({
        file,
        message:
          details || `google-java-format exited with code ${outcome.code}.`,
        code: outcome.code ?? undefined,
      });
    } else {
      result.formattedFiles.push(file);
    }
    return result;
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
          message: "google-java-format execution cancelled.",
        });
        break;
      }
      const original = checkOnly
        ? await readFile(file, "utf8").catch((error: unknown) => {
            result.success = false;
            result.errors.push({
              file,
              message: error instanceof Error ? error.message : String(error),
            });
            return null;
          })
        : null;
      if (checkOnly && original === null) continue;
      const args = checkOnly ? [file] : ["--replace", file];
      const outcome = await runProcess(
        this.executable,
        [...this.prefixArgs, ...args],
        options
      );
      if (outcome.aborted) {
        result.success = false;
        result.errors.push({
          file,
          message: "google-java-format execution cancelled.",
        });
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({
          file,
          message: `google-java-format timed out after ${options.timeoutMs ?? 30_000} ms.`,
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
            details || `google-java-format exited with code ${outcome.code}.`,
          code: outcome.code ?? undefined,
        });
        continue;
      }
      if (!checkOnly) {
        result.formattedFiles.push(file);
        continue;
      }
      if (outcome.stdout === original) result.unchangedFiles.push(file);
      else {
        result.success = false;
        result.formattedFiles.push(file);
        const diff = createUnifiedDiff(file, original!, outcome.stdout);
        if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
      }
    }
    return result;
  }
}
