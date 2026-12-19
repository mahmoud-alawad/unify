import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  createUnifiedDiff,
  javaExecutable,
  runProcess,
  type FormatterAdapter,
  type FormatterRange,
  type FormatOptions,
  type FormatResult,
} from "@unify/core";

export class KotlinAdapter implements FormatterAdapter {
  readonly name = "ktfmt";
  readonly languages = ["kotlin"] as const;
  readonly extensions = [".kt", ".kts"] as const;
  /** Overrides are for tests; by default the tool is resolved from the environment on every call. */
  constructor(
    private readonly executableOverride?: string,
    private readonly prefixArgsOverride?: readonly string[]
  ) {}

  private get executable(): string {
    return (
      this.executableOverride ??
      (process.env.KTFMT_JAR ? javaExecutable() : "ktfmt")
    );
  }

  private get prefixArgs(): readonly string[] {
    return (
      this.prefixArgsOverride ??
      (process.env.KTFMT_JAR ? ["-jar", process.env.KTFMT_JAR] : [])
    );
  }
  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (
        await runProcess(this.executable, [...this.prefixArgs, "--help"], {
          cwd,
          timeoutMs: 5_000,
        })
      ).code === 0
    );
  }
  async getVersion(_cwd: string): Promise<string | null> {
    return null;
  }
  async supportsFile(file: string): Promise<boolean> {
    const lower = file.toLowerCase();
    return lower.endsWith(".kt") || lower.endsWith(".kts");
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
        errors: [{ file, message: "ktfmt execution cancelled." }],
      };
    }
    const help = await runProcess(
      this.executable,
      [...this.prefixArgs, "--help"],
      { cwd: options.cwd, timeoutMs: 5_000 }
    );
    if (
      help.code !== 0 ||
      !help.stdout.concat(help.stderr).includes("--offset") ||
      !help.stdout.concat(help.stderr).includes("--length")
    ) {
      return {
        ...result,
        success: false,
        errors: [
          {
            file,
            message:
              "The installed ktfmt CLI does not support offset/length range formatting. Install a version that supports --offset and --length.",
          },
        ],
      };
    }
    const outcome = await runProcess(
      this.executable,
      [
        ...this.prefixArgs,
        "--enable-editorconfig",
        "--offset",
        String(range.startOffset),
        "--length",
        String(range.endOffset - range.startOffset),
        file,
      ],
      options
    );
    if (outcome.aborted) {
      result.success = false;
      result.errors.push({ file, message: "ktfmt execution cancelled." });
    } else if (outcome.timedOut) {
      result.success = false;
      result.errors.push({
        file,
        message: `ktfmt timed out after ${options.timeoutMs ?? 30_000} ms.`,
        code: "TIMEOUT",
      });
    } else if (outcome.code !== 0) {
      result.success = false;
      const details = [outcome.stderr.trim(), outcome.stdout.trim()]
        .filter(Boolean)
        .join("\n");
      result.errors.push({
        file,
        message: details || `ktfmt exited with code ${outcome.code}.`,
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
        result.errors.push({ file, message: "ktfmt execution cancelled." });
        break;
      }
      let tempDir: string | undefined;
      let target = file;
      try {
        const original = checkOnly ? await readFile(file, "utf8") : null;
        if (checkOnly) {
          tempDir = await mkdtemp(join(dirname(file), ".unify-ktfmt-"));
          target = join(tempDir, basename(file));
          await copyFile(file, target);
        }
        const outcome = await runProcess(
          this.executable,
          [...this.prefixArgs, "--enable-editorconfig", target],
          options
        );
        if (outcome.aborted) {
          result.success = false;
          result.errors.push({ file, message: "ktfmt execution cancelled." });
          break;
        }
        if (outcome.timedOut) {
          result.success = false;
          result.errors.push({
            file,
            message: `ktfmt timed out after ${options.timeoutMs ?? 30_000} ms.`,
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
            message: details || `ktfmt exited with code ${outcome.code}.`,
            code: outcome.code ?? undefined,
          });
          continue;
        }
        if (!checkOnly) {
          result.formattedFiles.push(file);
          continue;
        }
        const formatted = await readFile(target, "utf8");
        if (formatted === original) result.unchangedFiles.push(file);
        else {
          result.success = false;
          result.formattedFiles.push(file);
          const diff = createUnifiedDiff(file, original!, formatted);
          if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
        }
      } catch (error) {
        result.success = false;
        result.errors.push({
          file,
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        if (tempDir)
          await rm(tempDir, { recursive: true, force: true }).catch(
            () => undefined
          );
      }
    }
    return result;
  }
}
