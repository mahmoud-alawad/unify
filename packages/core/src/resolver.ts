import { extname } from "node:path";
import type { FormatterAdapter, UcfConfig } from "./types.js";

export interface ResolutionIssue {
  file?: string;
  message: string;
  code: "UNKNOWN_FORMATTER" | "UNSUPPORTED_FILE" | "FORMATTER_CONFLICT";
}

export interface ResolvedFiles {
  byAdapter: Map<FormatterAdapter, string[]>;
  issues: ResolutionIssue[];
}

const EXTENSION_LANGUAGES: Record<string, string> = {
  ".html": "html", ".htm": "html", ".css": "css", ".scss": "scss", ".sass": "scss",
  ".less": "less", ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript",
  ".cjs": "javascript", ".ts": "typescript", ".tsx": "typescript", ".mts": "typescript",
  ".cts": "typescript", ".json": "json", ".jsonc": "json", ".json5": "json",
  ".yaml": "yaml", ".yml": "yaml", ".md": "markdown", ".mdx": "markdown",
  ".svg": "svg", ".xml": "xml", ".vue": "vue", ".svelte": "svelte",
  ".php": "php", ".rs": "rust", ".go": "go", ".py": "python", ".pyi": "python",
  ".sh": "shell", ".bash": "shell", ".zsh": "shell", ".sql": "sql",
  ".java": "java", ".kt": "kotlin", ".kts": "kotlin", ".rb": "ruby",
  ".c": "c", ".h": "c", ".cc": "cpp", ".cpp": "cpp", ".hpp": "cpp",
};

export function detectLanguage(file: string): string | null {
  const normalized = file.replaceAll("\\", "/").toLowerCase();
  if (normalized.endsWith(".blade.php")) return "blade";
  const name = normalized.slice(normalized.lastIndexOf("/") + 1);
  if (name === "dockerfile") return "dockerfile";
  if (name === "makefile" || name === "gnumakefile") return "makefile";
  return EXTENSION_LANGUAGES[extname(name)] ?? null;
}

async function adapterSupports(adapter: FormatterAdapter, file: string, cwd: string): Promise<boolean> {
  if (adapter.supportsFile) return adapter.supportsFile(file, cwd);
  const extension = extname(file).toLowerCase();
  return adapter.extensions.some((item) => item.toLowerCase() === extension);
}

/**
 * Resolve each file to exactly one adapter. Explicit language configuration wins;
 * otherwise UCF uses capability detection and reports ambiguous matches.
 */
export async function resolveFiles(
  files: readonly string[],
  adapters: readonly FormatterAdapter[],
  config: UcfConfig,
  cwd: string,
): Promise<ResolvedFiles> {
  const byAdapter = new Map<FormatterAdapter, string[]>();
  const issues: ResolutionIssue[] = [];

  for (const file of files) {
    const language = detectLanguage(file);
    const configuredName = language ? config.languages?.[language]?.formatter : undefined;

    if (configuredName) {
      const adapter = adapters.find((item) => item.name === configuredName);
      if (!adapter) {
        issues.push({ file, code: "UNKNOWN_FORMATTER", message: `Language "${language}" is configured to use unknown formatter "${configuredName}".` });
        continue;
      }
      let supported = false;
      try { supported = await adapterSupports(adapter, file, cwd); }
      catch (error) {
        issues.push({ file, code: "UNSUPPORTED_FILE", message: `Could not verify support in formatter "${adapter.name}": ${error instanceof Error ? error.message : String(error)}` });
        continue;
      }
      if (!supported) {
        issues.push({ file, code: "UNSUPPORTED_FILE", message: `Formatter "${adapter.name}" is configured for "${language}" but does not support this file.` });
        continue;
      }
      const group = byAdapter.get(adapter) ?? [];
      group.push(file);
      byAdapter.set(adapter, group);
      continue;
    }

    const candidates: FormatterAdapter[] = [];
    for (const adapter of adapters) {
      try { if (await adapterSupports(adapter, file, cwd)) candidates.push(adapter); }
      catch { /* An adapter unable to inspect a file is not a candidate. */ }
    }
    if (candidates.length === 1) {
      const adapter = candidates[0]!;
      const group = byAdapter.get(adapter) ?? [];
      group.push(file);
      byAdapter.set(adapter, group);
    } else if (candidates.length > 1) {
      issues.push({ file, code: "FORMATTER_CONFLICT", message: `Multiple formatters support this file (${candidates.map((item) => item.name).join(", ")}). Configure languages.${language ?? "unknown"}.formatter to choose one.` });
    }
  }

  return { byAdapter, issues };
}
