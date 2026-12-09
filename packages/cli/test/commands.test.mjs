import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cli = resolve("dist/index.js");

test("CLI lists the new language adapters in JSON", () => {
  const result = spawnSync(process.execPath, [cli, "languages", "--json"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const names = report.languages.map((item) => item.formatter);
  for (const name of ["google-java-format", "rufo", "sqlfluff", "ktfmt"]) {
    assert.ok(names.includes(name), `Missing adapter ${name}`);
  }
});

test("CLI documents concurrency and progress options", () => {
  const result = spawnSync(process.execPath, [cli, "--help"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--concurrency N/);
  assert.match(result.stdout, /--progress/);
});

test("CLI rejects invalid concurrency values", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-cli-concurrency-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const result = spawnSync(
    process.execPath,
    [cli, "scan", ".", "--concurrency", "0"],
    {
      cwd,
      encoding: "utf8",
      timeout: 30_000,
    }
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /between 1 and 32/);
});
