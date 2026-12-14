import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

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

async function isRunnable(path: string): Promise<boolean> {
  try {
    await access(
      path,
      process.platform === "win32" ? constants.F_OK : constants.X_OK
    );
    return true;
  } catch {
    return false;
  }
}

/** Directories holding globally installed tools: Composer's global bin, then PATH. */
function globalBinDirs(): string[] {
  const composerHome = process.env.COMPOSER_HOME;
  const home = homedir();
  return [
    ...(composerHome ? [join(composerHome, "vendor", "bin")] : []),
    join(home, ".composer", "vendor", "bin"),
    join(home, ".config", "composer", "vendor", "bin"),
    ...(process.env.APPDATA
      ? [join(process.env.APPDATA, "Composer", "vendor", "bin")]
      : []),
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean),
  ];
}

/**
 * Locate a PHP tool: the project's `vendor/bin` first, then a global install
 * (Composer global bin or PATH). Returns null when neither exists.
 */
export async function findPhpTool(
  cwd: string,
  name: string
): Promise<string | null> {
  const local = await findComposerBin(cwd, name);
  if (local) return local;
  const names =
    process.platform === "win32"
      ? [name, `${name}.bat`, `${name}.cmd`, `${name}.exe`, `${name}.phar`]
      : [name];
  for (const dir of globalBinDirs())
    for (const candidate of names) {
      const path = join(dir, candidate);
      if (await isRunnable(path)) return path;
    }
  return null;
}

/** Composer bin scripts are PHP files; Windows cannot execute them directly, so run them through `php`. */
export function composerInvocation(
  script: string,
  args: readonly string[]
): { command: string; args: string[] } {
  return process.platform === "win32" && !/\.(exe|bat|cmd)$/i.test(script)
    ? { command: "php", args: [script, ...args] }
    : { command: script, args: [...args] };
}
