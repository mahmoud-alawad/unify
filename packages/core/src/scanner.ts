import { readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

export interface ScanOptions {
  cwd: string;
  ignore?: readonly string[];
  extensions?: readonly string[];
}

// Directory names (rather than root-anchored globs) are intentional: these
// defaults must also exclude nested dependency/build directories.
const DEFAULT_IGNORES = [
  ".git",
  ".tools",
  "node_modules",
  "vendor",
  "dist",
  "build",
  ".next",
  "coverage",
];

function globToRegExp(pattern: string): RegExp {
  let source = "^";
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!;
    const next = pattern[index + 1];
    if (char === "*" && next === "*") {
      if (pattern[index + 2] === "/") {
        source += "(?:.*/)?";
        index += 2;
      } else {
        source += ".*";
        index++;
      }
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(source + "$");
}

function matchesIgnore(
  relativePath: string,
  patterns: readonly string[]
): boolean {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\.\//, "");
  return patterns.some((rawPattern) => {
    let pattern = rawPattern.trim().replaceAll("\\", "/").replace(/^\.\//, "");
    if (!pattern || pattern.startsWith("#")) return false;
    pattern = pattern.replace(/^\/+/, "").replace(/\/$/, "");
    if (!pattern) return false;

    // A pattern without a slash applies to any path segment (gitignore-style).
    if (!pattern.includes("/")) {
      return normalized
        .split("/")
        .some((segment) => globToRegExp(pattern).test(segment));
    }
    const expression = globToRegExp(pattern);
    return expression.test(normalized) || expression.test(normalized + "/");
  });
}

/** Check a single absolute or project-relative path against the same ignore rules as scanFiles. */
export function isIgnoredPath(
  file: string,
  options: Pick<ScanOptions, "cwd" | "ignore">
): boolean {
  const root = resolve(options.cwd);
  const absolute = resolve(root, file);
  const relativePath = relative(root, absolute).replaceAll("\\", "/");
  const ignores = [...DEFAULT_IGNORES, ...(options.ignore ?? [])];
  return matchesIgnore(relativePath, ignores);
}

/** Recursively collect files, applying basic gitignore-style patterns and extension filters. */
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
        const extensionMatches =
          !allowed ||
          [...allowed].some((extension) => lowerName.endsWith(extension));
        if (extensionMatches) results.push(absolute);
      }
    }
  }

  await visit(root);
  return results.sort();
}
