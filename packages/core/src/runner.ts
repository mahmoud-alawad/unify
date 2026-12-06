import type { FormatterAdapter, FormatterMode, FormatResult } from "./types.js";
import type { ResolutionIssue } from "./resolver.js";

export interface RunnerOptions {
  mode: FormatterMode;
  cwd: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface RunnerResult extends FormatResult {
  issues: ResolutionIssue[];
  adapterResults: Array<{ adapter: string; result: FormatResult }>;
}

function emptyResult(): FormatResult {
  return { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
}

/** Execute resolved adapter groups and aggregate their results consistently. */
export async function runFormatters(
  groups: ReadonlyMap<FormatterAdapter, readonly string[]>,
  options: RunnerOptions,
  issues: readonly ResolutionIssue[] = [],
): Promise<RunnerResult> {
  const aggregate: RunnerResult = {
    ...emptyResult(),
    issues: [...issues],
    adapterResults: [],
  };
  if (issues.length) aggregate.success = false;

  for (const [adapter, files] of groups) {
    if (options.signal?.aborted) {
      aggregate.success = false;
      aggregate.errors.push({ message: "UCF execution was cancelled." });
      break;
    }
    if (!files.length) continue;

    try {
      if (!(await adapter.isAvailable(options.cwd))) {
        aggregate.success = false;
        aggregate.errors.push({
          message: `Formatter "${adapter.name}" is not available. Install it using the tool's official instructions; UCF never installs formatters automatically.`,
        });
        continue;
      }
      const formatOptions = { cwd: options.cwd, mode: options.mode, write: options.mode === "write", signal: options.signal, timeoutMs: options.timeoutMs };
      const result = options.mode === "write"
        ? await adapter.format(files, formatOptions)
        : await adapter.check(files, formatOptions);
      aggregate.adapterResults.push({ adapter: adapter.name, result });
      aggregate.formattedFiles.push(...result.formattedFiles);
      aggregate.unchangedFiles.push(...result.unchangedFiles);
      aggregate.errors.push(...result.errors);
      if (result.diffs?.length) aggregate.diffs = [...(aggregate.diffs ?? []), ...result.diffs];
      if (!result.success) aggregate.success = false;
    } catch (error) {
      aggregate.success = false;
      aggregate.errors.push({
        message: `Formatter "${adapter.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  return aggregate;
}
