import { spawn } from "node:child_process";
import type { FormatterAdapter, FormatOptions, FormatResult } from "@ucf/core";

/** Delegates Go formatting to the gofmt executable from the Go toolchain. */
export class GofmtAdapter implements FormatterAdapter {
  readonly name = "gofmt";
  readonly languages = ["go"] as const;
  readonly extensions = [".go"] as const;

  async isAvailable(cwd: string): Promise<boolean> {
    const outcome = await this.execute(["-h"], cwd);
    return outcome.code === 0 || (outcome.code === 2 && /usage:\s*gofmt/i.test(outcome.stderr + outcome.stdout));
  }

  async supportsFile(file: string, _cwd: string): Promise<boolean> {
    return file.toLowerCase().endsWith(".go");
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
      const child = spawn("gofmt", args, {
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
      const outcome = await this.execute(checkOnly ? ["-d", file] : ["-w", file], options.cwd, options.signal);
      if (outcome.code === 0) {
        if (checkOnly && outcome.stdout.trim()) {
          result.success = false;
          result.formattedFiles.push(file);
        } else {
          (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
        }
        continue;
      }

      result.success = false;
      const details = [outcome.stderr.trim(), outcome.stdout.trim()].filter(Boolean).join("\n");
      result.errors.push({
        file,
        message: outcome.code === null
          ? `Could not start gofmt. Install the Go toolchain or make gofmt available on PATH. ${details}`
          : details || `gofmt exited with code ${outcome.code}.`,
        code: outcome.code ?? undefined,
      });
    }
    return result;
  }
}
