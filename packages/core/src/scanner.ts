import { readdir } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

export interface ScanOptions {
  cwd: string;
  ignore?: readonly string[];
  extensions?: readonly string[];
}

const DEFAULT_IGNORES = new Set([
  ".git",
  "node_modules",
  "vendor",
  "dist",
  "build",
  ".next",
  "coverage",
]);

function matchesIgnore(relativePath: string, patterns: readonly string[]): boolean {
  const normalized = relativePath.replaceAll("\\", "/");
  return patterns.some((pattern) => {
    const value = pattern.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
    if (!value) return false;
    if (value.endsWith("/**")) {
      const prefix = value.slice(0, -3);
      return normalized === prefix || normalized.startsWith(`${prefix}/`);
    }
    if (value.includes("*")) {
      const escaped = value.replace(/[.+^$()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
      return new RegExp(`^${escaped}$`).test(normalized);
    }
    return normalized === value || normalized.startsWith(`${value}/`);
  });
}

/** Recursively collect files, applying simple ignore patterns and extension filters. */
export async function scanFiles(options: ScanOptions): Promise<string[]> {
  const root = resolve(options.cwd);
  const ignores = [...DEFAULT_IGNORES, ...(options.ignore ?? [])];
  const allowed = options.extensions
    ? new Set(options.extensions.map((item) => item.toLowerCase()))
    : undefined;
  const results: string[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = join(directory, entry.name);
      const relativePath = relative(root, absolute).replaceAll("\\", "/");
      if (matchesIgnore(relativePath, ignores)) continue;

      if (entry.isDirectory()) {
        await visit(absolute);
      } else if (entry.isFile()) {
        const lowerName = entry.name.toLowerCase();
        const extensionMatches = !allowed || [...allowed].some((extension) => lowerName.endsWith(extension));
        if (extensionMatches) results.push(absolute);
      }
    }
  }

  await visit(root);
  return results.sort();
}
