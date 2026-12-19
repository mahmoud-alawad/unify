import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = join(root, "packages", "unify-pnpm-consumer-fixture");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    shell: process.platform === "win32",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(
    result.status,
    0,
    `Command failed: ${command} ${args.join(" ")} (status ${result.status})`
  );
  return result.stdout.trim();
}

try {
  await rm(fixture, { recursive: true, force: true });
  await mkdir(fixture, { recursive: true });
  await writeFile(
    join(fixture, "package.json"),
    JSON.stringify({
      name: "unify-p2-consumer-fixture",
      private: true,
      version: "1.0.0",
      packageManager: "pnpm@9.15.0",
      devDependencies: { "@unify/cli": "workspace:*" },
    }, null, 2) + "\n"
  );
  await writeFile(
    join(fixture, "sample.js"),
    "const answer={meaning:42};\nconsole.log(answer)\n"
  );

  // The fixture is a visible package/* workspace member and consumes the local CLI.
  run("pnpm", [
    "install",
    "--no-frozen-lockfile",
    "--filter",
    "./packages/unify-pnpm-consumer-fixture...",
  ]);
  const version = run("pnpm", ["exec", "unify", "--version"], { cwd: fixture });
  assert.equal(version, "0.1.0");

  run("pnpm", ["exec", "unify", "init"], { cwd: fixture });
  const config = JSON.parse(await readFile(join(fixture, ".unifyrc.json"), "utf8"));
  assert.ok(config && typeof config === "object", "unify init must create valid JSON config");

  const scan = run("pnpm", ["exec", "unify", "scan", "."], { cwd: fixture });
  assert.match(scan, /sample\.js/, "scan must discover the consumer source file");
  run("pnpm", ["exec", "unify", "format", "."], { cwd: fixture });
  run("pnpm", ["exec", "unify", "check", "."], { cwd: fixture });
  console.log("pnpm workspace consumer smoke test passed.");
} finally {
  await rm(fixture, { recursive: true, force: true });
}
