import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KotlinAdapter } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-ktfmt-"));
  const mock = join(cwd, "mock.cjs");
  await writeFile(mock, [
    'const fs = require("node:fs");',
    'const args = process.argv.slice(2);',
    'if (args[0] === "--version") { console.log("ktfmt 0.53"); process.exit(0); }',
    'const file = args[args.length - 1];',
    'fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/fun  main/g, "fun main"));'
  ].join("\n"), "utf8");
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, adapter: new KotlinAdapter(process.execPath, [mock]) };
}

test("ktfmt adapter detects Kotlin files and reports version", async (t) => {
  const f = await fixture(t);
  assert.equal(await f.adapter.supportsFile("src/Main.kt"), true);
  assert.equal(await f.adapter.supportsFile("build.gradle.kts"), true);
  assert.equal(await f.adapter.supportsFile("Main.java"), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
  assert.match(await f.adapter.getVersion(f.cwd), /ktfmt/);
});

test("ktfmt check uses a temporary copy and format writes the target", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "Main.kt");
  const source = "fun  main() {}\n";
  await writeFile(file, source, "utf8");
  const checked = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(checked.success, false);
  assert.ok(checked.diffs?.[0]?.diff.includes("fun main"));
  assert.equal(await readFile(file, "utf8"), source);
  const formatted = await f.adapter.format([file], { cwd: f.cwd, mode: "write" });
  assert.equal(formatted.success, true);
  assert.equal(await readFile(file, "utf8"), "fun main() {}\n");
});
