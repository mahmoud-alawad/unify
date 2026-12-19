import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  createUnifiedDiff,
  runProcess,
  type FormatterAdapter,
  type FormatOptions,
  type FormatResult,
} from "@unify/core";

export class RubyAdapter implements FormatterAdapter {
  readonly name = "rufo";
  readonly languages = ["ruby"] as const;
  readonly extensions = [".rb", ".rake", ".gemspec"] as const;
  constructor(
    private readonly executable = "rufo",
    private readonly prefixArgs: readonly string[] = []
  ) {}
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
        result.errors.push({ file, message: "Rufo execution cancelled." });
        break;
      }
      let tempDir: string | undefined;
      let target = file;
      try {
        const original = checkOnly ? await readFile(file, "utf8") : null;
        if (checkOnly) {
          tempDir = await mkdtemp(join(dirname(file), ".unify-rufo-"));
          target = join(tempDir, basename(file));
          await copyFile(file, target);
        }
        const outcome = await runProcess(
          this.executable,
          [...this.prefixArgs, target],
          options
        );
        if (outcome.aborted) {
          result.success = false;
          result.errors.push({ file, message: "Rufo execution cancelled." });
          break;
        }
        if (outcome.timedOut) {
          result.success = false;
          result.errors.push({
            file,
            message: `Rufo timed out after ${options.timeoutMs ?? 30_000} ms.`,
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
            message: details || `rufo exited with code ${outcome.code}.`,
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
