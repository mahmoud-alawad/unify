import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createUnifiedDiff } from "./diff.js";
import { runProcess } from "./process.js";
import type { FormatOptions, FormatResult, FormatterAdapter } from "./types.js";

/** Split a command line into arguments, honouring single and double quotes. No shell is involved. */
export function splitCommand(command: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  let started = false;
  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started || current) parts.push(current);
      current = "";
      started = false;
    } else current += char;
  }
  if (quote) throw new Error(`Unterminated quote in command: ${command}`);
  if (started || current) parts.push(current);
  return parts;
}

/**
 * Runs a user-supplied command per file, as configured by `languages.<name>.command`.
 * `{file}` is replaced by the absolute file path; without it the path is appended.
 * The command must rewrite the file in place. Check mode runs it on a temporary copy.
 */
export class CommandAdapter implements FormatterAdapter {
  readonly languages: readonly string[] = [];
  readonly extensions: readonly string[] = [];
  readonly implicit = false;
  private readonly argv: string[];
  readonly name: string;

  /** `command` is a full command line, or just the executable when `args` is given. */
  constructor(command: string, args?: readonly string[]) {
    this.argv = args ? [command, ...args] : splitCommand(command);
    if (!this.argv.length) throw new Error("Custom command is empty.");
    this.name = args ? [command, ...args].join(" ") : command;
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async supportsFile(): Promise<boolean> {
    return true;
  }

  format(files: readonly string[], options: FormatOptions) {
    return this.run(files, options, false);
  }

  check(files: readonly string[], options: FormatOptions) {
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
        result.errors.push({ file, message: "Custom command cancelled." });
        break;
      }
      const original = resolve(options.cwd, file);
      const scratch = checkOnly
        ? await mkdtemp(join(tmpdir(), "unify-command-"))
        : undefined;
      try {
        const target = scratch ? join(scratch, basename(original)) : original;
        if (scratch) await copyFile(original, target);
        const before = await readFile(target, "utf8");
        const args = this.argv
          .slice(1)
          .map((item) => item.replaceAll("{file}", target));
        if (!this.argv.some((item) => item.includes("{file}")))
          args.push(target);
        const command = this.argv[0]!.replaceAll("{file}", target);
        const outcome = await runProcess(command, args, options);
        if (outcome.code !== 0) {
          result.success = false;
          result.errors.push({
            file,
            message: outcome.timedOut
              ? `Custom command timed out after ${options.timeoutMs ?? 30_000} ms.`
              : [outcome.stderr.trim(), outcome.stdout.trim()]
                  .filter(Boolean)
                  .join("\n") ||
                `Custom command "${this.name}" exited with code ${outcome.code}.`,
            ...(outcome.code !== null ? { code: outcome.code } : {}),
          });
          if (outcome.aborted) break;
          continue;
        }
        const after = await readFile(target, "utf8");
        if (after === before) result.unchangedFiles.push(file);
        else {
          result.formattedFiles.push(file);
          if (checkOnly) {
            result.success = false;
            const diff = createUnifiedDiff(file, before, after);
            if (diff) result.diffs = [...(result.diffs ?? []), { file, diff }];
          }
        }
      } catch (error) {
        result.success = false;
        result.errors.push({
          file,
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        if (scratch) await rm(scratch, { recursive: true, force: true });
      }
    }
    return result;
  }
}
