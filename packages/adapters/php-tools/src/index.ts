import { resolve } from "node:path";
import type {
  FormatterAdapter,
  FormatOptions,
  FormatResult,
  ProcessResult,
} from "@unify/core";
import {
  composerInvocation,
  fileExtension,
  findPhpTool,
  runProcess,
} from "@unify/core";

type Verdict =
  | { kind: "ok" }
  | { kind: "dirty"; diff?: string }
  | { kind: "error"; message?: string };

abstract class ComposerPhpAdapter implements FormatterAdapter {
  abstract readonly name: string;
  readonly languages = ["php"] as const;
  readonly extensions = [".php"] as const;
  protected abstract readonly label: string;
  protected abstract readonly formatBin: string;
  protected abstract readonly checkBin: string;
  protected abstract readonly installHint: string;
  protected abstract args(file: string, checkOnly: boolean): string[];
  protected abstract verdict(
    outcome: ProcessResult,
    checkOnly: boolean
  ): Verdict;

  async isAvailable(cwd: string): Promise<boolean> {
    return (
      (await findPhpTool(cwd, this.formatBin)) !== null &&
      (await findPhpTool(cwd, this.checkBin)) !== null
    );
  }

  async getVersion(cwd: string): Promise<string | null> {
    const script = await findPhpTool(cwd, this.checkBin);
    if (!script) return null;
    const call = composerInvocation(script, ["--version"]);
    const outcome = await runProcess(call.command, call.args, {
      cwd,
      timeoutMs: 5_000,
    });
    return outcome.code === 0
      ? (outcome.stdout || outcome.stderr).trim().split(/\r?\n/)[0] || null
      : null;
  }

  async supportsFile(file: string): Promise<boolean> {
    return fileExtension(file) === ".php";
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
    if (!files.length) return result;
    const script = await findPhpTool(
      options.cwd,
      checkOnly ? this.checkBin : this.formatBin
    );
    if (!script) {
      return {
        ...result,
        success: false,
        errors: [
          {
            message: `Could not start ${this.label} because it was found neither in the project (vendor/bin) nor installed globally. ${this.installHint}`,
          },
        ],
      };
    }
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
      const call = composerInvocation(
        script,
        this.args(resolve(options.cwd, file), checkOnly)
      );
      const outcome = await runProcess(call.command, call.args, options);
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
            ? `Could not start ${this.label}. Ensure PHP is installed and the project dependency exists. ${details}`
            : details || `${this.label} exited with code ${outcome.code}.`,
        code: outcome.code ?? undefined,
      });
    }
    return result;
  }
}

export class PhpCsFixerAdapter extends ComposerPhpAdapter {
  readonly name = "php-cs-fixer";
  protected readonly label = "PHP-CS-Fixer";
  protected readonly formatBin = "php-cs-fixer";
  protected readonly checkBin = "php-cs-fixer";
  protected readonly installHint =
    'Install it with "composer require --dev friendsofphp/php-cs-fixer".';
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly ? ["fix", "--dry-run", "--diff", file] : ["fix", file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    if (outcome.code === 0) return { kind: "ok" };
    if (checkOnly && outcome.code === 8) {
      const diff = [outcome.stdout.trim(), outcome.stderr.trim()]
        .filter(Boolean)
        .join("\n");
      return { kind: "dirty", ...(diff ? { diff } : {}) };
    }
    return { kind: "error" };
  }
}

export class PintAdapter extends ComposerPhpAdapter {
  readonly name = "pint";
  protected readonly label = "Laravel Pint";
  protected readonly formatBin = "pint";
  protected readonly checkBin = "pint";
  protected readonly installHint =
    'Install it with "composer require --dev laravel/pint".';
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly ? ["--test", "-v", file] : [file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    if (outcome.code === 0) return { kind: "ok" };
    if (checkOnly && outcome.code === 1) {
      const diff = [outcome.stdout.trim(), outcome.stderr.trim()]
        .filter(Boolean)
        .join("\n");
      return { kind: "dirty", ...(diff ? { diff } : {}) };
    }
    return { kind: "error" };
  }
}

export class PhpcsAdapter extends ComposerPhpAdapter {
  readonly name = "phpcs";
  protected readonly label = "PHP_CodeSniffer";
  protected readonly formatBin = "phpcbf";
  protected readonly checkBin = "phpcs";
  protected readonly installHint =
    'Install it with "composer require --dev squizlabs/php_codesniffer".';
  protected args(file: string, checkOnly: boolean): string[] {
    return checkOnly ? ["--report=diff", file] : [file];
  }
  protected verdict(outcome: ProcessResult, checkOnly: boolean): Verdict {
    // phpcbf: 0 nothing to fix, 1 all fixed, 2 some unfixable, 3 error. phpcs: 0 clean, 1/2 violations, 3 error.
    if (outcome.code === 0) return { kind: "ok" };
    if (checkOnly) {
      const diff = outcome.stdout.trim();
      return outcome.code === 1 || (outcome.code === 2 && diff)
        ? { kind: "dirty", ...(diff ? { diff } : {}) }
        : { kind: "error" };
    }
    return outcome.code === 1 ? { kind: "ok" } : { kind: "error" };
  }
}
