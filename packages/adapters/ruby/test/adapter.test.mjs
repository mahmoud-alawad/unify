import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RubyAdapter } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-rufo-"));
  const mock = join(cwd, "mock.cjs");
  await writeFile(
    mock,
    [
      'const fs = require("node:fs");',
      "const args = process.argv.slice(2);",
      'if (args[0] === "--help") { console.log("rufo usage"); process.exit(0); }',
      "const file = args[args.length - 1];",
      'fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/x=1/g, "x = 1"));',
    ].join("\n"),
    "utf8"
  );
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, adapter: new RubyAdapter(process.execPath, [mock]) };
}

test("Rufo adapter detects Ruby files and availability", async (t) => {
  const f = await fixture(t);
  assert.equal(await f.adapter.supportsFile("lib/a.rb"), true);
  assert.equal(await f.adapter.supportsFile("Rakefile"), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
  assert.equal(await f.adapter.getVersion(f.cwd), null);
});

test("Rufo check formats a temporary copy and leaves source untouched", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "space name.rb");
  await writeFile(file, "x=1\n", "utf8");
  const checked = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(checked.success, false);
  assert.ok(checked.diffs?.[0]?.diff.includes("x = 1"));
  assert.equal(await readFile(file, "utf8"), "x=1\n");
  const formatted = await f.adapter.format([file], {
    cwd: f.cwd,
    mode: "write",
  });
  assert.equal(formatted.success, true);
  assert.equal(await readFile(file, "utf8"), "x = 1\n");
});
