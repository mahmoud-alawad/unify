import { access } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/** Find `vendor/bin/<name>` in `cwd` or the nearest parent project directory. */
export async function findComposerBin(
  cwd: string,
  name: string
): Promise<string | null> {
  let current = resolve(cwd);
  while (true) {
    const candidate = resolve(current, "vendor", "bin", name);
    try {
      await access(candidate);
      return candidate;
    } catch {
      /* Continue to the parent directory. */
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** Composer bin scripts are PHP files; Windows cannot execute them directly, so run them through `php`. */
export function composerInvocation(
  script: string,
  args: readonly string[]
): { command: string; args: string[] } {
  return process.platform === "win32"
    ? { command: "php", args: [script, ...args] }
    : { command: script, args: [...args] };
}
