import { access } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type {
  FormatterAdapter,
  FormatOptions,
  FormatResult,
  ProcessResult,
} from "@unify/core";
import { fileExtension, runProcess } from "@unify/core";

type Verdict =
  | { kind: "ok" }
  | { kind: "dirty"; diff?: string }
  | { kind: "error"; message?: string };

/** `node_modules/.bin/<name>` in `cwd` or the nearest parent (POSIX only; `.cmd` shims cannot be spawned without a shell). */
async function findNodeBin(cwd: string, name: string): Promise<string | null> {
  if (process.platform === "win32") return null;
  for (let current = resolve(cwd); ; current = dirname(current)) {
    const candidate = resolve(current, "node_modules", ".bin", name);
    if (
      await access(candidate).then(
        () => true,
        () => false
      )
    )
      return candidate;
    if (dirname(current) === current) return null;
  }
}

/**
 * Shared behavior for single-executable tools that process one file per call.
 * These adapters are opt-in (`implicit = false`): they overlap with other adapters
 * or may not be installed, so they only run when `.unifyrc.json` names them.
 */
abstract class ToolAdapter implements FormatterAdapter {
  abstract readonly name: string;
  abstract readonly languages: readonly string[];
  abstract readonly extensions: readonly string[];
  readonly implicit = false;
  protected abstract readonly label: string;
  protected abstract readonly bin: string;
  protected abstract readonly installHint: string;
  /** Look in the project's node_modules/.bin before PATH. */
  protected readonly nodeLocal: boolean = false;
  protected readonly versionArgs: readonly string[] = ["--version"];
  protected abstract args(file: string, checkOnly: boolean): string[];
  protected abstract verdict(
    outcome: ProcessResult,
    checkOnly: boolean
  ): Verdict;

  private async executable(cwd: string): Promise<string> {
    return (
      (this.nodeLocal ? await findNodeBin(cwd, this.bin) : null) ?? this.bin
    );
  }

  async isAvailable(cwd: string): Promise<boolean> {
    const outcome = await runProcess(
      await this.executable(cwd),
      [...this.versionArgs],
      { cwd, timeoutMs: 10_000 }
    );
    return outcome.code === 0;
  }

  async getVersion(cwd: string): Promise<string | null> {
    const outcome = await runProcess(
      await this.executable(cwd),
      [...this.versionArgs],
      { cwd, timeoutMs: 10_000 }
    );
    return outcome.code === 0
      ? (outcome.stdout || outcome.stderr).trim().split(/\r?\n/)[0] || null
      : null;
  }

  async supportsFile(file: string): Promise<boolean> {
    return this.extensions.includes(fileExtension(file));
  }

  format(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult> {
    return this.run(files, options, false);
  }

  check(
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
    const executable = await this.executable(options.cwd);
    for (const file of files) {
      const cancelled = () => {
        result.success = false;
        result.errors.push({
          file,
          message: `${this.label} execution cancelled.`,
        });
      };
      if (options.signal?.aborted) {
        cancelled();
        break;
      }
      const outcome = await runProcess(
        executable,
        this.args(resolve(options.cwd, file), checkOnly),
        options
      );
      if (outcome.aborted) {
        cancelled();
        break;
      }
      if (outcome.timedOut) {
        result.success = false;
        result.errors.push({
          file,
          message: `${this.label} timed out after ${options.timeoutMs ?? 30_000} ms.`,
          code: "TIMEOUT",
        });
        continue;
      }
      const verdict = this.verdict(outcome, checkOnly);
      if (verdict.kind === "ok") {
        (checkOnly ? result.unchangedFiles : result.formattedFiles).push(file);
        continue;
      }
      result.success = false;
      if (verdict.kind === "dirty") {
        result.formattedFiles.push(file);
        if (verdict.diff)
          result.diffs = [
            ...(result.diffs ?? []),
            { file, diff: verdict.diff },
          ];
        continue;
      }
      const details =
        verdict.message ??
        [outcome.stderr.trim(), outcome.stdout.trim()]
          .filter(Boolean)
          .join("\n");
      result.errors.push({
        file,
        message:
          outcome.code === null
            ? `Could not start ${this.label}. ${this.installHint} ${details}`
            : details || `${this.label} exited with code ${outcome.code}.`,
        code: outcome.code ?? undefined,
      });
    }
    return result;
  }
}

function dirtyWithDiff(outcome: ProcessResult): Verdict {
  const diff = outcome.stdout.trim() || outcome.stderr.trim();
  return { kind: "dirty", ...(diff ? { diff } : {}) };
}

/** Biome (https://biomejs.dev): JS/TS/JSON/CSS formatter, an alternative to Prettier. */
export class BiomeAdapter extends ToolAdapter {
  readonly name = "biome";
  readonly languages = ["javascript", "typescript", "json", "css"] as const;
  readonly extensions = [
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".json",
    ".jsonc",
    ".css",
  ] as const;
  protected readonly label = "Biome";
  protected readonly bin = "biome";
  protected readonly nodeLocal = true;
  protected readonly installHint =
    'Install it with "pnpm add -D @biomejs/biome" (or your package manager).';
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly
      ? ["format", "--colors=off", file]
      : ["format", "--write", "--colors=off", file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    if (outcome.code === 0) return { kind: "ok" };
    return checkOnly && outcome.code === 1
      ? dirtyWithDiff(outcome)
      : { kind: "error" };
  }
}

/** shfmt (https://github.com/mvdan/sh): shell script formatter. */
export class ShfmtAdapter extends ToolAdapter {
  readonly name = "shfmt";
  readonly languages = ["shell"] as const;
  readonly extensions = [".sh", ".bash"] as const;
  protected readonly label = "shfmt";
  protected readonly bin = "shfmt";
  protected readonly installHint =
    "Install shfmt (for example `go install mvdan.cc/sh/v3/cmd/shfmt@latest` or your package manager) and make it available on PATH.";
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly ? ["-d", file] : ["-w", file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    if (outcome.code === 0) return { kind: "ok" };
    return checkOnly && outcome.code === 1
      ? dirtyWithDiff(outcome)
      : { kind: "error" };
  }
}

/** Taplo (https://taplo.tamasfe.dev): TOML formatter. */
export class TaploAdapter extends ToolAdapter {
  readonly name = "taplo";
  readonly languages = ["toml"] as const;
  readonly extensions = [".toml"] as const;
  protected readonly label = "Taplo";
  protected readonly bin = "taplo";
  protected readonly installHint =
    "Install it with `cargo install taplo-cli --locked` (or your package manager) and make taplo available on PATH.";
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly
      ? ["format", "--check", "--colors", "never", file]
      : ["format", "--colors", "never", file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    if (outcome.code === 0) return { kind: "ok" };
    return checkOnly && outcome.code === 1
      ? dirtyWithDiff(outcome)
      : { kind: "error" };
  }
}

/**
 * ESLint as a fixer (`"fix": ["eslint"]`): applies autofixable rule fixes only.
 * Remaining lint problems are not Unify's concern — only a failed run (config or crash) is an error.
 */
export class EslintAdapter extends ToolAdapter {
  readonly name = "eslint";
  readonly languages = ["javascript", "typescript", "vue"] as const;
  readonly extensions = [
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".vue",
  ] as const;
  protected readonly label = "ESLint";
  protected readonly bin = "eslint";
  protected readonly nodeLocal = true;
  protected readonly installHint =
    'Install it with "pnpm add -D eslint" (or your package manager).';
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly
      ? ["--fix-dry-run", "--format", "json", file]
      : ["--fix", file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    // Exit 2 is a configuration or internal failure; exit 1 only means unfixable problems remain.
    if (outcome.code !== 0 && outcome.code !== 1) return { kind: "error" };
    if (!checkOnly) return { kind: "ok" };
    try {
      const report = JSON.parse(outcome.stdout) as Array<{ output?: string }>;
      return report.some((entry) => entry.output !== undefined)
        ? { kind: "dirty" }
        : { kind: "ok" };
    } catch {
      return { kind: "error", message: "ESLint returned unparseable output." };
    }
  }
}
