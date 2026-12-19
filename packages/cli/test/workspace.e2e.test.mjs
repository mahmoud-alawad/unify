import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cli = resolve("dist/index.js");

test("CLI resolves the workspace-root config when invoked from a pnpm package", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "unify pnpm workspace "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageDir = join(root, "packages", "api");
  const sourceDir = join(packageDir, "src");
  await mkdir(sourceDir, { recursive: true });
  await writeFile(
    join(root, "pnpm-workspace.yaml"),
    'packages:\n  - "packages/*"\n',
    "utf8"
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "fixture-workspace",
      private: true,
      packageManager: "pnpm@9.15.0",
    }),
    "utf8"
  );
  await writeFile(
    join(root, ".unifyrc.json"),
    JSON.stringify({
      languages: { java: { formatter: "google-java-format" } },
    }),
    "utf8"
  );
  await writeFile(
    join(packageDir, "package.json"),
    JSON.stringify({
      name: "@fixture/api",
      private: true,
    }),
    "utf8"
  );
  const file = join(sourceDir, "Main.java");
  await writeFile(file, "class Main {}", "utf8");

  const result = spawnSync(process.execPath, [cli, "scan", ".", "--json"], {
    cwd: packageDir,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.files.length, 1);
  assert.equal(await realpath(report.files[0].file), await realpath(file));
  assert.equal(report.files[0].formatter, "google-java-format");
});
