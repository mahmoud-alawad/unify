import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { delimiter, extname, join, resolve } from "node:path";

export interface ProcessOptions {
  cwd: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const WINDOWS_EXTENSIONS = [".com", ".exe", ".bat", ".cmd"];

/** Find a Windows executable, including project-local command shims and PATHEXT files. */
async function resolveWindowsCommand(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv
): Promise<string> {
  const hasPath = command.includes("/") || command.includes("\\");
  const extensions = extname(command)
    ? [""]
    : (env.PATHEXT ?? WINDOWS_EXTENSIONS.join(";"))
        .split(";")
        .filter(Boolean)
        .map((extension) => extension.startsWith(".") ? extension : `.${extension}`);

  const candidates: string[] = [];
  if (hasPath) {
    for (const extension of extensions) candidates.push(`${command}${extension}`);
  } else {
    // Prefer project tools so every adapter gets the same local-tool resolution.
    for (let current = resolve(cwd); ; current = resolve(current, "..")) {
      for (const extension of extensions) {
        candidates.push(join(current, "node_modules", ".bin", `${command}${extension}`));
      }
      const parent = resolve(current, "..");
      if (parent === current) break;
    }
    for (const directory of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
      const normalized = directory.replace(/^"|"$/g, "");
      for (const extension of extensions) {
        candidates.push(join(normalized, `${command}${extension}`));
      }
    }
  }

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Continue through PATH and PATHEXT candidates.
    }
  }
  return command;
}

/**
 * PowerShell safely dispatches batch files with an argument array. The command
 * and arguments are base64-encoded into the script so paths and arguments never
 * become executable PowerShell source.
 */
function windowsBatchInvocation(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv
): { command: string; args: string[] } {
  const commandData = Buffer.from(command, "utf8").toString("base64");
  const argsData = Buffer.from(JSON.stringify(args), "utf8").toString("base64");
  const script = [
    `$command = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${commandData}'))`,
    `$arguments = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${argsData}')) | ConvertFrom-Json`,
    "& $command @arguments",
    "exit $LASTEXITCODE",
  ].join("; ");
  const encodedScript = Buffer.from(script, "utf16le").toString("base64");
  const systemRoot = env.SystemRoot ?? env.SYSTEMROOT ?? process.env.SystemRoot;
  const powershell = systemRoot
    ? join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    : "powershell.exe";
  return {
    command: powershell,
    args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedScript],
  };
}

/**
 * Execute a formatter without a shell for native executables. On Windows,
 * .bat/.cmd tools are dispatched through PowerShell with a safely encoded
 * argument array. Processes are terminated on abort or timeout; stdout/stderr
 * and the final exit code are captured consistently.
 */
export async function runProcess(
  command: string,
  args: readonly string[],
  options: ProcessOptions
): Promise<ProcessResult> {
  if (options.signal?.aborted) {
    return {
      code: null,
      stdout: "",
      stderr: "Process cancelled before start.",
      timedOut: false,
      aborted: true,
    };
  }

  const env = options.env ?? process.env;
  const executable = process.platform === "win32"
    ? await resolveWindowsCommand(command, options.cwd, env)
    : command;
  if (options.signal?.aborted) {\n    return {\n      code: null,\n      stdout: "",\n      stderr: "Process cancelled before start.",\n      timedOut: false,\n      aborted: true,\n    };\n  }\n\n  const batchFile = process.platform === "win32" && /\.(bat|cmd)$/i.test(executable);
  const invocation = batchFile
    ? windowsBatchInvocation(executable, args, env)
    : { command: executable, args: [...args] };

  return new Promise((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const child = spawn(invocation.command, invocation.args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const cleanup = () => {
      clearTimeout(timeout);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", onAbort);
    };
    const finish = (code: number | null, error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) stderr = [stderr, error.message].filter(Boolean).join("\\n");
      resolvePromise({ code, stdout, stderr, timedOut, aborted });
    };
    const terminate = (reason: "timeout" | "abort") => {
      if (settled) return;
      if (reason === "timeout") timedOut = true;
      else aborted = true;
      try {
        child.kill("SIGTERM");
      } catch {
        /* The process may already have exited. */
      }
      killTimer = setTimeout(() => {
        if (!settled) {
          try {
            child.kill("SIGKILL");
          } catch {
            /* Best effort hard stop. */
          }
        }
      }, 1_000);
    };
    const onAbort = () => terminate("abort");
    const timeout = setTimeout(
      () => terminate("timeout"),
      timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS
    );

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.once("error", (error) => finish(null, error));
    child.once("close", (code) => finish(code));

    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
  });
}

export function javaExecutable(): string {
  const home = process.env.JAVA_HOME;
  return home
    ? join(home, "bin", process.platform === "win32" ? "java.exe" : "java")
    : "java";
}
