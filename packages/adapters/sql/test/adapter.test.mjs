import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqlAdapter } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-sqlfluff-"));
  const mock = join(cwd, "mock.cjs");
  await writeFile(
    mock,
    [
      'const fs = require("node:fs");',
      "const args = process.argv.slice(2);",
      'if (args[0] === "--version") { console.log("sqlfluff 3.4.0"); process.exit(0); }',
      "const file = args[args.length - 1];",
      'fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/select 1/i, "SELECT 1"));',
    ].join("\n"),
    "utf8"
  );
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, adapter: new SqlAdapter(process.execPath, [mock]) };
}

test("SQLFluff adapter detects SQL and reports version", async (t) => {
  const f = await fixture(t);
  assert.equal(await f.adapter.supportsFile("query.sql"), true);
  assert.equal(await f.adapter.supportsFile("query.py"), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
  assert.match(await f.adapter.getVersion(f.cwd), /sqlfluff/);
});

test("SQLFluff check compares a temporary copy and supports paths with spaces", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "query with spaces.sql");
  await writeFile(file, "select 1\n", "utf8");
  const checked = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(checked.success, false);
  assert.ok(checked.diffs?.[0]?.diff.includes("SELECT 1"));
  assert.equal(await readFile(file, "utf8"), "select 1\n");
  const formatted = await f.adapter.format([file], {
    cwd: f.cwd,
    mode: "write",
  });
  assert.equal(formatted.success, true);
  assert.equal(await readFile(file, "utf8"), "SELECT 1\n");
});
