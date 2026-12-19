export type FormatterMode = "write" | "check";

export interface FormatOptions {
  mode: FormatterMode;
  cwd: string;
  write?: boolean;
  configPath?: string;
  signal?: AbortSignal;
  /** Maximum duration for each external formatter process (default: 30 seconds). */
  timeoutMs?: number;
}

export interface FormatResult {
  success: boolean;
  /** Unified diff text for files that would change in check mode, when supported. */
  diffs?: Array<{ file: string; diff: string }>;
  formattedFiles: string[];
  unchangedFiles: string[];
  errors: Array<{
    file?: string;
    message: string;
    code?: string | number;
  }>;
}

export interface FormatterRange {
  /** Zero-based source offsets, matching Prettier rangeStart/rangeEnd semantics. */
  startOffset: number;
  endOffset: number;
}

export interface FormatterAdapter {
  /** Stable adapter identifier used in .unifyrc.json. */
  readonly name: string;
  /** Language identifiers handled by this adapter. An empty array means dynamic language detection. */
  readonly languages: readonly string[];
  /** File extensions handled by this adapter. An empty array means the adapter discovers support dynamically. */
  readonly extensions: readonly string[];

  isAvailable(cwd: string): Promise<boolean>;
  /** Optional installed formatter version for diagnostics. */
  getVersion?(cwd: string): Promise<string | null>;
  format(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult>;
  check(
    files: readonly string[],
    options: FormatOptions
  ): Promise<FormatResult>;
  /** Optional in-memory editor range capability, implemented by adapters that support it. */
  formatRange?(
    file: string,
    range: FormatterRange,
    options: FormatOptions
  ): Promise<FormatResult>;
  /** Optional dynamic file capability check. */
  supportsFile?(file: string, cwd: string): Promise<boolean>;
  /**
   * When false, the adapter is never picked automatically for a file; it only runs when
   * `.unifyrc.json` names it. Use for tools that overlap with another adapter or that a project may not have.
   */
  readonly implicit?: boolean;
  /** Optional: true when the tool's own ignore file (e.g. .prettierignore) excludes the file. Such files are skipped silently. */
  isIgnored?(file: string, cwd: string): Promise<boolean>;
}

export interface UnifyConfig {
  languages?: Record<
    string,
    {
      /** Adapter name, executable path, or (when it contains whitespace) a custom command line. With `command`, a display label. */
      formatter: string;
      /** Custom executable run once per file; `args` may use `{file}` (appended when absent). */
      command?: string;
      args?: string[];
      fix?: string[];
    }
  >;
  ignore?: string[];
}
