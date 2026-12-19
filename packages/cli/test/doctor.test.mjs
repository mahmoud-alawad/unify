import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cli = resolve("dist/index.js");

async function runDoctor(t, config) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-doctor-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  if (config !== undefined)
    await writeFile(join(cwd, ".unifyrc.json"), JSON.stringify(config), "utf8");
  const result = spawnSync(process.execPath, [cli, "doctor", "--json"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.ok(result.stdout, result.stderr);
  return { ...result, report: JSON.parse(result.stdout) };
}

test("doctor emits machine-readable diagnostics when using defaults", async (t) => {
  const result = await runDoctor(t);
  assert.equal(result.report.config.valid, true);
  assert.equal(result.report.config.usingDefaults, true);
  assert.ok(Array.isArray(result.report.formatters));
  assert.ok(Array.isArray(result.report.optionalPrettierPlugins));
});

test("doctor identifies unknown formatter mappings", async (t) => {
  const result = await runDoctor(t, {
    languages: { ruby: { formatter: "unknown-tool" } },
  });
  assert.equal(result.status, 1);
  assert.deepEqual(result.report.unknownFormatters, [
    { language: "ruby", formatter: "unknown-tool" },
  ]);
  assert.equal(result.report.success, false);
});

test("doctor reports invalid configuration without crashing", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-doctor-invalid-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, ".unifyrc.json"), "{", "utf8");
  const result = spawnSync(process.execPath, [cli, "doctor", "--json"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.config.valid, false);
  assert.match(report.config.error, /Invalid JSON/);
});
