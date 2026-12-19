import type { FormatterAdapter, FormatterMode, FormatResult } from "./types.js";
import type { ResolutionIssue, ResolvedFiles } from "./resolver.js";

export interface RunnerProgress {
  completed: number;
  total: number;
  adapter: string;
  status: "started" | "completed" | "failed" | "skipped";
}

export interface RunnerOptions {
  mode: FormatterMode;
  cwd: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Maximum number of adapter groups running at once. Defaults to 1. */
  concurrency?: number;
  /** Called as adapter groups start and finish. Callback failures are ignored. */
  onProgress?: (progress: RunnerProgress) => void;
}

export interface RunnerResult extends FormatResult {
  issues: ResolutionIssue[];
  adapterResults: Array<{ adapter: string; result: FormatResult }>;
}

function emptyResult(): FormatResult {
  return { success: true, formattedFiles: [], unchangedFiles: [], errors: [] };
}

function notify(options: RunnerOptions, progress: RunnerProgress): void {
  try {
    options.onProgress?.(progress);
  } catch {
    /* Progress reporting must not interrupt formatting. */
  }
}

/** Execute resolved adapter groups with bounded concurrency and aggregate results. */
export async function runFormatters(
  groups: ReadonlyMap<FormatterAdapter, readonly string[]>,
  options: RunnerOptions,
  issues: readonly ResolutionIssue[] = []
): Promise<RunnerResult> {
  const aggregate: RunnerResult = {
    ...emptyResult(),
    issues: [...issues],
    adapterResults: [],
  };
  if (issues.length) aggregate.success = false;

  const tasks = [...groups].filter(([, files]) => files.length > 0);
  const total = tasks.length;
  const concurrency = Number.isFinite(options.concurrency)
    ? Math.max(1, Math.min(32, Math.floor(options.concurrency!)))
    : 1;
  let next = 0;
  let completed = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      if (options.signal?.aborted) return;
      const index = next++;
      if (index >= tasks.length) return;
      const [adapter, files] = tasks[index];
      notify(options, {
        completed,
        total,
        adapter: adapter.name,
        status: "started",
      });
      let taskResult: FormatResult;
      let status: RunnerProgress["status"] = "completed";
      try {
        if (!(await adapter.isAvailable(options.cwd))) {
          taskResult = {
            ...emptyResult(),
            success: false,
            errors: [
              {
                message: `Formatter "${adapter.name}" is not available. Install it using the tool's official instructions; Unify never installs formatters automatically.`,
              },
            ],
          };
          status = "failed";
        } else {
          const formatOptions = {
            cwd: options.cwd,
            mode: options.mode,
            write: options.mode === "write",
            signal: options.signal,
            timeoutMs: options.timeoutMs,
          };
          taskResult =
            options.mode === "write"
              ? await adapter.format(files, formatOptions)
              : await adapter.check(files, formatOptions);
          if (!taskResult.success) status = "failed";
        }
      } catch (error) {
        taskResult = {
          ...emptyResult(),
          success: false,
          errors: [
            {
              message: `Formatter "${adapter.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
        };
        status = "failed";
      }

      aggregate.adapterResults[index] = {
        adapter: adapter.name,
        result: taskResult,
      };
      aggregate.formattedFiles.push(...taskResult.formattedFiles);
      aggregate.unchangedFiles.push(...taskResult.unchangedFiles);
      aggregate.errors.push(...taskResult.errors);
      if (taskResult.diffs?.length)
        aggregate.diffs = [...(aggregate.diffs ?? []), ...taskResult.diffs];
      if (!taskResult.success) aggregate.success = false;
      completed++;
      notify(options, { completed, total, adapter: adapter.name, status });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, total) }, () => worker())
  );
  if (options.signal?.aborted && completed < total) {
    aggregate.success = false;
    aggregate.errors.push({ message: "Unify execution was cancelled." });
    for (let index = 0; index < tasks.length; index++) {
      if (!aggregate.adapterResults[index]) {
        const [adapter] = tasks[index];
        notify(options, {
          completed,
          total,
          adapter: adapter.name,
          status: "skipped",
        });
      }
    }
  }
  aggregate.adapterResults = aggregate.adapterResults.filter(Boolean);
  return aggregate;
}

/**
 * Run a resolution: fixers first (so the formatter has the last word on layout), then formatters.
 * In check mode both run and a file needing either is reported.
 */
export async function runResolved(
  resolved: Pick<ResolvedFiles, "byAdapter" | "fixers" | "issues">,
  options: RunnerOptions
): Promise<RunnerResult> {
  const fixed = resolved.fixers.size
    ? await runFormatters(resolved.fixers, options)
    : undefined;
  const formatted = await runFormatters(
    resolved.byAdapter,
    options,
    resolved.issues
  );
  if (!fixed) return formatted;
  const needing = new Set([
    ...fixed.formattedFiles,
    ...formatted.formattedFiles,
  ]);
  return {
    ...formatted,
    success: formatted.success && fixed.success,
    formattedFiles: [...needing],
    unchangedFiles: [
      ...new Set([...fixed.unchangedFiles, ...formatted.unchangedFiles]),
    ].filter((file) => !needing.has(file)),
    errors: [...fixed.errors, ...formatted.errors],
    ...(fixed.diffs || formatted.diffs
      ? { diffs: [...(fixed.diffs ?? []), ...(formatted.diffs ?? [])] }
      : {}),
    adapterResults: [...fixed.adapterResults, ...formatted.adapterResults],
  };
}
