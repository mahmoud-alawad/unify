import { extname } from "node:path";
import { CommandAdapter } from "./command.js";
import type { FormatterAdapter, UnifyConfig } from "./types.js";

export interface ResolutionIssue {
  file?: string;
  message: string;
  code: "UNKNOWN_FORMATTER" | "UNSUPPORTED_FILE" | "FORMATTER_CONFLICT";
}

export interface ResolvedFiles {
  byAdapter: Map<FormatterAdapter, string[]>;
  /** Extra tools (e.g. ESLint) configured through `fix`, run before the formatter. */
  fixers: Map<FormatterAdapter, string[]>;
  issues: ResolutionIssue[];
}

const EXTENSION_LANGUAGES: Record<string, string> = {
  ".html": "html",
  ".htm": "html",
  ".css": "css",
  ".scss": "scss",
  ".sass": "scss",
  ".less": "less",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".json": "json",
  ".jsonc": "json",
  ".json5": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".md": "markdown",
  ".mdx": "markdown",
  ".svg": "svg",
  ".twig": "twig",
  ".xml": "xml",
  ".xsd": "xml",
  ".xsl": "xml",
  ".xslt": "xml",
  ".wsdl": "xml",
  ".plist": "xml",
  ".vue": "vue",
  ".svelte": "svelte",
  ".astro": "astro",
  ".php": "php",
  ".rs": "rust",
  ".go": "go",
  ".py": "python",
  ".pyi": "python",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".sql": "sql",
  ".toml": "toml",
  ".java": "java",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".rb": "ruby",
  ".rake": "ruby",
  ".gemspec": "ruby",
  ".c": "c",
  ".h": "c",
  ".cc": "cpp",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".cxx": "cpp",
  ".hh": "cpp",
  ".hxx": "cpp",
};

/** Compound extensions that must be matched whole; `extname` would only see the last segment. */
const COMPOUND_EXTENSIONS = [".blade.php"] as const;

/** Lower-cased file extension, aware of compound template extensions such as `.blade.php`. */
export function fileExtension(file: string): string {
  const lower = file.replaceAll("\\", "/").toLowerCase();
  return (
    COMPOUND_EXTENSIONS.find((item) => lower.endsWith(item)) ?? extname(lower)
  );
}

export function detectLanguage(file: string): string | null {
  const normalized = file.replaceAll("\\", "/").toLowerCase();
  if (fileExtension(normalized) === ".blade.php") return "blade";
  const name = normalized.slice(normalized.lastIndexOf("/") + 1);
  if (name === "dockerfile") return "dockerfile";
  if (name === "makefile" || name === "gnumakefile") return "makefile";
  return EXTENSION_LANGUAGES[extname(name)] ?? null;
}

/** Executable basenames that map to an adapter whose name differs from the tool name. */
const TOOL_ALIASES: Record<string, string> = { phpcbf: "phpcs" };

/**
 * Match a configured `formatter` value to an adapter. Accepts the adapter name, an
 * executable path such as `./vendor/bin/pint` (matched by its basename), or a
 * Prettier plugin package such as `prettier-plugin-blade` (handled by Prettier).
 */
export function findAdapter<T extends { name: string }>(
  adapters: readonly T[],
  formatter: string
): T | undefined {
  const exact = adapters.find((item) => item.name === formatter);
  if (exact) return exact;
  const base = formatter
    .replaceAll("\\", "/")
    .split("/")
    .pop()!
    .replace(/\.(phar|exe|cmd|bat|js)$/i, "")
    .toLowerCase();
  const name =
    /(^|-)prettier-plugin-/.test(base) || base.startsWith("prettier-plugin-")
      ? "prettier"
      : (TOOL_ALIASES[base] ?? base);
  return adapters.find((item) => item.name === name);
}

const commandAdapters = new Map<string, CommandAdapter>();

/**
 * `findAdapter`, plus custom commands: a configured value containing whitespace
 * (for example `vendor/bin/php-cs-fixer fix --config .cs.php {file}`) runs as-is, once per file.
 * Single-word values stay strict so typos are still reported as unknown formatters.
 */
export function resolveFormatter(
  adapters: readonly FormatterAdapter[],
  formatter: string,
  args?: readonly string[]
): FormatterAdapter | undefined {
  if (!args) {
    const found = findAdapter(adapters, formatter);
    if (found || !/\s/.test(formatter)) return found;
  }
  const key = JSON.stringify([formatter, args]);
  let custom = commandAdapters.get(key);
  if (!custom) {
    custom = new CommandAdapter(formatter, args);
    commandAdapters.set(key, custom);
  }
  return custom;
}

async function adapterSupports(
  adapter: FormatterAdapter,
  file: string,
  cwd: string
): Promise<boolean> {
  if (adapter.supportsFile) return adapter.supportsFile(file, cwd);
  const extension = fileExtension(file);
  return adapter.extensions.some((item) => item.toLowerCase() === extension);
}

/**
 * Resolve each file to exactly one adapter. Explicit language configuration wins;
 * otherwise Unify uses capability detection and reports ambiguous matches.
 */
export async function resolveFiles(
  files: readonly string[],
  adapters: readonly FormatterAdapter[],
  config: UnifyConfig,
  cwd: string
): Promise<ResolvedFiles> {
  const byAdapter = new Map<FormatterAdapter, string[]>();
  const fixers = new Map<FormatterAdapter, string[]>();
  const issues: ResolutionIssue[] = [];

  for (const file of files) {
    const language = detectLanguage(file);
    const rule = language ? config.languages?.[language] : undefined;
    const configuredName = rule?.formatter;

    if (configuredName) {
      const adapter = rule?.command
        ? resolveFormatter(adapters, rule.command, rule.args ?? [])
        : resolveFormatter(adapters, configuredName);
      if (!adapter) {
        issues.push({
          file,
          code: "UNKNOWN_FORMATTER",
          message: `Language "${language}" is configured to use unknown formatter "${configuredName}".`,
        });
        continue;
      }
      let supported = false;
      try {
        if (await adapter.isIgnored?.(file, cwd)) continue;
        supported = await adapterSupports(adapter, file, cwd);
      } catch (error) {
        issues.push({
          file,
          code: "UNSUPPORTED_FILE",
          message: `Could not verify support in formatter "${adapter.name}": ${error instanceof Error ? error.message : String(error)}`,
        });
        continue;
      }
      if (!supported) {
        issues.push({
          file,
          code: "UNSUPPORTED_FILE",
          message: `Formatter "${adapter.name}" is configured for "${language}" but does not support this file.`,
        });
        continue;
      }
      const group = byAdapter.get(adapter) ?? [];
      group.push(file);
      byAdapter.set(adapter, group);
      for (const name of config.languages?.[language!]?.fix ?? []) {
        const fixer = resolveFormatter(adapters, name);
        if (!fixer) {
          issues.push({
            file,
            code: "UNKNOWN_FORMATTER",
            message: `Language "${language}" lists unknown fixer "${name}".`,
          });
          continue;
        }
        try {
          if (await fixer.isIgnored?.(file, cwd)) continue;
          if (!(await adapterSupports(fixer, file, cwd))) continue;
        } catch {
          continue;
        }
        const fixerGroup = fixers.get(fixer) ?? [];
        fixerGroup.push(file);
        fixers.set(fixer, fixerGroup);
      }
      continue;
    }

    const candidates: FormatterAdapter[] = [];
    for (const adapter of adapters) {
      if (adapter.implicit === false) continue;
      try {
        if (await adapterSupports(adapter, file, cwd)) candidates.push(adapter);
      } catch {
        /* An adapter unable to inspect a file is not a candidate. */
      }
    }
    if (candidates.length === 1) {
      const adapter = candidates[0]!;
      const group = byAdapter.get(adapter) ?? [];
      group.push(file);
      byAdapter.set(adapter, group);
    } else if (candidates.length > 1) {
      issues.push({
        file,
        code: "FORMATTER_CONFLICT",
        message: `Multiple formatters support this file (${candidates.map((item) => item.name).join(", ")}). Configure languages.${language ?? "unknown"}.formatter to choose one.`,
      });
    }
  }

  return { byAdapter, fixers, issues };
}
