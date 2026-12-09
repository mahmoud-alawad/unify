import { dirname, resolve } from "node:path";
import { stat } from "node:fs/promises";
import { loadConfig, type LoadedConfig } from "./config.js";
import { resolveFiles, type ResolutionIssue } from "./resolver.js";
import { isIgnoredPath, scanFiles } from "./scanner.js";
import { runFormatters } from "./runner.js";
import type { FormatResult, FormatterAdapter } from "./types.js";

export interface UcfOptions {
  /** Project or workspace root. Defaults to process.cwd(). */
  cwd?: string;
  /** Formatter adapters available to this UCF instance. */
  adapters: readonly FormatterAdapter[];
  /** Optional explicit path to a .ucfrc.json file. */
  configPath?: string;
}

export interface UcfScanResult {
  path: string;
  cwd: string;
  config: LoadedConfig;
  files: Array<{ file: string; formatter: string }>;
  issues: ResolutionIssue[];
  byAdapter: Map<FormatterAdapter, string[]>;
}

export interface UcfOperationOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  concurrency?: number;
  onProgress?: (progress: import("./runner.js").RunnerProgress) => void;
}

/**
 * High-level programmatic UCF API. The caller supplies adapters so Core remains
 * independent of concrete formatter packages.
 */
export class Ucf {
  readonly cwd: string;
  readonly adapters: readonly FormatterAdapter[];
  private readonly configPath?: string;

  constructor(options: UcfOptions) {
    this.cwd = resolve(options.cwd ?? process.cwd());
    this.adapters = [...options.adapters];
    this.configPath = options.configPath;
  }

  async scan(target: string = this.cwd): Promise<UcfScanResult> {
    const absolute = resolve(this.cwd, target);
    const info = await stat(absolute);
    const cwd = info.isDirectory() ? absolute : dirname(absolute);
    const configSearchCwd = info.isDirectory() ? absolute : dirname(absolute);
    const configPath = this.configPath
      ? resolve(this.cwd, this.configPath)
      : undefined;
    const config = await loadConfig({ cwd: configSearchCwd, configPath });
    const configRoot = config.path ? dirname(config.path) : this.cwd;
    const candidates = info.isDirectory()
      ? await scanFiles({ cwd: absolute, ignore: config.config.ignore })
      : isIgnoredPath(absolute, {
            cwd: configRoot,
            ignore: config.config.ignore,
          })
        ? []
        : [absolute];
    const resolved = await resolveFiles(
      candidates,
      this.adapters,
      config.config,
      cwd
    );
    const files = [...resolved.byAdapter].flatMap(([adapter, adapterFiles]) =>
      adapterFiles.map((file) => ({ file, formatter: adapter.name }))
    );
    return {
      path: absolute,
      cwd,
      config,
      files,
      issues: resolved.issues,
      byAdapter: resolved.byAdapter,
    };
  }

  async format(
    target: string = this.cwd,
    options: UcfOperationOptions = {}
  ): Promise<FormatResult> {
    const scanned = await this.scan(target);
    return runFormatters(
      scanned.byAdapter,
      {
        cwd: scanned.cwd,
        mode: "write",
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        concurrency: options.concurrency,
        onProgress: options.onProgress,
      },
      scanned.issues
    );
  }

  async check(
    target: string = this.cwd,
    options: UcfOperationOptions = {}
  ): Promise<FormatResult> {
    const scanned = await this.scan(target);
    return runFormatters(
      scanned.byAdapter,
      {
        cwd: scanned.cwd,
        mode: "check",
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        concurrency: options.concurrency,
        onProgress: options.onProgress,
      },
      scanned.issues
    );
  }
}

export function createUcf(options: UcfOptions): Ucf {
  return new Ucf(options);
}
