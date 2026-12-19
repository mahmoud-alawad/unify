import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JavaAdapter } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-java-"));
  const mock = join(cwd, "mock.cjs");
  await writeFile(
    mock,
    [
      'const fs = require("node:fs");',
      "const args = process.argv.slice(2);",
      'if (args[0] === "--version") { console.log("mock-google-java-format 1.0"); process.exit(0); }',
      "const file = args[args.length - 1];",
      'const source = fs.readFileSync(file, "utf8");',
      'const formatted = source.replace(/class  Main/g, "class Main");',
      'if (args.includes("--replace")) fs.writeFileSync(file, formatted); else process.stdout.write(formatted);',
    ].join("\n"),
    "utf8"
  );
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, adapter: new JavaAdapter(process.execPath, [mock]) };
}

test("Java adapter detects files and reports its version", async (t) => {
  const f = await fixture(t);
  assert.equal(await f.adapter.supportsFile("Main.java"), true);
  assert.equal(await f.adapter.supportsFile("Main.kt"), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
  assert.match(await f.adapter.getVersion(f.cwd), /mock-google-java-format/);
});

test("Java adapter checks with a diff and formats in place", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "Main.java");
  const source = "class  Main {}\n";
  await writeFile(file, source, "utf8");
  const check = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(check.success, false);
  assert.ok(check.diffs?.[0]?.diff.includes("class Main"));
  assert.equal(await readFile(file, "utf8"), source);
  const formatted = await f.adapter.format([file], {
    cwd: f.cwd,
    mode: "write",
  });
  assert.equal(formatted.success, true);
  assert.equal(await readFile(file, "utf8"), "class Main {}\n");
});

test("google-java-format supports range formatting through source offsets", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "RangeMain.java");
  await writeFile(file, "class  Main {}\n", "utf8");
  const result = await f.adapter.formatRange(
    file,
    { startOffset: 0, endOffset: 10 },
    {
      cwd: f.cwd,
      mode: "write",
    }
  );
  assert.equal(result.success, true);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.match(await readFile(file, "utf8"), /class Main/);
});
