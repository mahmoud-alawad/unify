#!/usr/bin/env node

import { spawn } from "node:child_process";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.resolve(scriptDir, "..");
const packageJson = await import(path.join(extensionDir, "package.json"), {
  with: { type: "json" },
}).then((module) => module.default);

const extensionId = `${packageJson.publisher}.${packageJson.name}`;
const version = packageJson.version;
const extensionsRoot = path.resolve(
  process.env.EXT_DIR || path.join(os.homedir(), ".vscode", "extensions"),
);
const targetDir = path.join(extensionsRoot, `${extensionId}-${version}`);

function runBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["build"], {
      cwd: extensionDir,
      stdio: "inherit",
      // Windows exposes pnpm through a .cmd shim, which requires a shell.
      shell: process.platform === "win32",
    });

    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Extension build failed (exit code: ${code ?? "unknown"}).`));
    });
  });
}

async function install() {
  console.log(`Building ${extensionId}...`);
  await runBuild();

  await mkdir(extensionsRoot, { recursive: true });

  // Remove older local installs of this extension, without touching other extensions.
  const entries = await readdir(extensionsRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(`${extensionId}-`)) {
      await rm(path.join(extensionsRoot, entry.name), { recursive: true, force: true });
    }
  }

  await mkdir(targetDir, { recursive: true });
  for (const item of ["package.json", "language-configuration.json", "dist", "media", "syntaxes"]) {
    await cp(path.join(extensionDir, item), path.join(targetDir, item), {
      recursive: true,
      force: true,
    });
  }

  console.log(`Installed ${extensionId}@${version} to ${targetDir}`);
  console.log("Reload the VS Code window to apply the changes.");
}

install().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
