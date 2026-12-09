import { spawn } from "node:child_process";
import { join } from "node:path";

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

/**
 * Execute a formatter without a shell. Processes are terminated on abort or
 * timeout; stdout/stderr and the final exit code are captured consistently.
 */
export function runProcess(
  command: string,
  args: readonly string[],
  options: ProcessOptions
): Promise<ProcessResult> {
  if (options.signal?.aborted) {
    return Promise.resolve({
      code: null,
      stdout: "",
      stderr: "Process cancelled before start.",
      timedOut: false,
      aborted: true,
    });
  }

  return new Promise((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const child = spawn(command, [...args], {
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
      if (error) stderr = [stderr, error.message].filter(Boolean).join("\n");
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
