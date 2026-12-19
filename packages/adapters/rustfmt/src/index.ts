import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  createUnifiedDiff,
  runProcess,
  type FormatterAdapter,
  type FormatOptions,
  type FormatResult,
} from "@unify/core";

/** `$CARGO_HOME/bin/rustfmt` when CARGO_HOME is set (e.g. a project-local toolchain), otherwise `rustfmt` from PATH. */
function rustfmtExecutable(): string {
  const home = process.env.CARGO_HOME;
  return home
    ? join(
        home,
        "bin",
        process.platform === "win32" ? "rustfmt.exe" : "rustfmt"
      )
    : "rustfmt";
}

export class RustfmtAdapter implements FormatterAdapter {
  readonly name = "rustfmt";
  readonly languages = ["rust"] as const;
  readonly extensions = [".rs"] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (
        await runProcess(rustfmtExecutable(), ["--version"], {
          cwd,
          timeoutMs: 5_000,
        })
      ).code === 0
    );
  }
  async getVersion(cwd: string): Promise<string | null> {
    const result = await runProcess(rustfmtExecutable(), ["--version"], {
      cwd,
      timeoutMs: 5_000,
    });
    return result.code === 0
      ? (result.stdout || result.stderr).trim() || null
      : null;
  }
  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    return file.toLowerCase().endsWith(".rs");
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
        result.errors.push({ file, message: "rustfmt execution cancelled." });
        break;
      }
      const outcome = await runProcess(
        rustfmtExecutable(),
        checkOnly ? ["--check", file] : [file],
        options
      );
      if (outcome.aborted) {
        result.success = false;
        result.errors.push({ file, message: "rustfmt execution cancelled." });
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({
          file,
          message: `rustfmt timed out after ${options.timeoutMs ?? 30_000} ms.`,
          code: "TIMEOUT",
        });
        continue;
      }
      if (checkOnly && outcome.code === 1) {
        result.success = false;
        result.formattedFiles.push(file);
        const formatted = await runProcess(
          rustfmtExecutable(),
          ["--emit", "stdout", file],
          options
        );
        if (formatted.code === 0) {
          try {
            const original = await readFile(file, "utf8");
            const diff = createUnifiedDiff(file, original, formatted.stdout);
            if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
          } catch {
            /* Preserve the check result if source text cannot be read for a diff. */
          }
        }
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
              ? `Could not start rustfmt. Install Rust with rustup or make rustfmt available on PATH. ${details}`
              : details || `rustfmt exited with code ${outcome.code}.`,
          code: outcome.code ?? undefined,
        });
        continue;
      }
      (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
    }
    return result;
  }
}
