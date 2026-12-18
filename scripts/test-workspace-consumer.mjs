import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = await mkdtemp(join(tmpdir(), "ucf-pnpm-consumer-"));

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
  await writeFile(
    join(fixture, "package.json"),
    JSON.stringify({
      name: "ucf-p2-consumer-fixture",
      private: true,
      version: "1.0.0",
      packageManager: "pnpm@9.15.0",
      devDependencies: { "@ucf/cli": "workspace:*" },
    }, null, 2) + "\n"
  );
  await writeFile(
    join(fixture, "sample.js"),
    "const answer={meaning:42};\nconsole.log(answer)\n"
  );

  // The fixture is a separate workspace consumer package, not the CLI package itself.
  run("pnpm", ["install", "--no-frozen-lockfile", "--filter", "ucf-p2-consumer-fixture..."]);
  const version = run("pnpm", ["exec", "ucf", "--version"], { cwd: fixture });
  assert.equal(version, "0.1.0");

  run("pnpm", ["exec", "ucf", "init"], { cwd: fixture });
  const config = JSON.parse(await readFile(join(fixture, ".ucfrc.json"), "utf8"));
  assert.ok(config && typeof config === "object", "ucf init must create valid JSON config");

  const scan = run("pnpm", ["exec", "ucf", "scan", "."], { cwd: fixture });
  assert.match(scan, /sample\.js/, "scan must discover the consumer source file");
  run("pnpm", ["exec", "ucf", "format", "."], { cwd: fixture });
  run("pnpm", ["exec", "ucf", "check", "."], { cwd: fixture });
  console.log("External workspace consumer smoke test passed.");
} finally {
  await rm(fixture, { recursive: true, force: true });
}
