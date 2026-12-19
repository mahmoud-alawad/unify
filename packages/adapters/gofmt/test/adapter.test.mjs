import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  chmod,
  readFile,
  rm,
  access,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { GofmtAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-gofmt-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  const log = join(cwd, "calls.jsonl");
  const executable = join(bin, "gofmt");
  const script = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.UNIFY_GOFMT_TEST_LOG, JSON.stringify(args) + "\\n");
if (args.length === 1 && args[0] === "-h") { process.stderr.write("usage: gofmt [flags] [path ...]\\n"); process.exit(2); }
const file = args[args.length - 1] || "";
if (args[0] === "-d" && file.endsWith("dirty.go")) { process.stdout.write("diff " + file + "\\n"); process.exit(0); }
if (file.endsWith("broken.go")) { process.stderr.write("failed to parse Go source"); process.exit(2); }
process.exit(0);
`;
  await writeFile(executable, script, "utf8");
  await chmod(executable, 0o755);
  const oldPath = process.env.PATH;
  const oldLog = process.env.UNIFY_GOFMT_TEST_LOG;
  process.env.PATH = bin;
  process.env.UNIFY_GOFMT_TEST_LOG = log;
  t.after(async () => {
    if (oldPath === undefined) delete process.env.PATH;
    else process.env.PATH = oldPath;
    if (oldLog === undefined) delete process.env.UNIFY_GOFMT_TEST_LOG;
    else process.env.UNIFY_GOFMT_TEST_LOG = oldLog;
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, log, executable, adapter: new GofmtAdapter() };
}

testPosix("detects Go source files and finds gofmt on PATH", async (t) => {
  const f = await fixture(t);
  assert.equal(f.adapter.name, "gofmt");
  assert.deepEqual(f.adapter.languages, ["go"]);
  assert.deepEqual(f.adapter.extensions, [".go"]);
  assert.equal(await f.adapter.supportsFile("cmd/main.go", f.cwd), true);
  assert.equal(await f.adapter.supportsFile("cmd/main.GO", f.cwd), true);
  assert.equal(await f.adapter.supportsFile("cmd/main.go.txt", f.cwd), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
});

testPosix("format invokes gofmt -w for every Go source file", async (t) => {
  const f = await fixture(t);
  const files = [join(f.cwd, "main.go"), join(f.cwd, "lib.go")];
  const result = await f.adapter.format(files, {
    cwd: f.cwd,
    mode: "write",
    write: true,
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.formattedFiles, files);
  assert.deepEqual(result.unchangedFiles, []);
  const calls = (await readFile(f.log, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(calls, [["-w", files[0]], ["-w", files[1]]]);
});

testPosix(
  "check uses gofmt -d and reports files with a diff as dirty",
  async (t) => {
    const f = await fixture(t);
    const clean = join(f.cwd, "clean.go");
    const dirty = join(f.cwd, "dirty.go");
    const result = await f.adapter.check([clean, dirty], {
      cwd: f.cwd,
      mode: "check",
    });
    assert.equal(result.success, false);
    assert.deepEqual(result.unchangedFiles, [clean]);
    assert.deepEqual(result.formattedFiles, [dirty]);
    const calls = (await readFile(f.log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(calls, [["-d", clean], ["-d", dirty]]);
  }
);

testPosix("reports gofmt diagnostics against the affected file", async (t) => {
  const f = await fixture(t);
  const broken = join(f.cwd, "broken.go");
  const result = await f.adapter.format([broken], {
    cwd: f.cwd,
    mode: "write",
    write: true,
  });
  assert.equal(result.success, false);
  assert.equal(result.errors[0].file, broken);
  assert.match(result.errors[0].message, /failed to parse Go source/);
  assert.equal(result.errors[0].code, 2);
});

testPosix("passes paths as arguments without invoking a shell", async (t) => {
  const f = await fixture(t);
  const marker = join(f.cwd, "should-not-exist.go");
  const file = join(f.cwd, `semi;touch ${marker}`);
  const result = await f.adapter.format([file], {
    cwd: f.cwd,
    mode: "write",
    write: true,
  });
  assert.equal(result.success, true);
  await assert.rejects(access(marker));
  const calls = (await readFile(f.log, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(calls[0], ["-w", resolve(file)]);
});

testPosix(
  "returns an empty successful result without starting gofmt",
  async (t) => {
    const f = await fixture(t);
    const result = await f.adapter.check([], { cwd: f.cwd, mode: "check" });
    assert.deepEqual(result, {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    });
  }
);

testPosix(
  "provides an actionable message when gofmt cannot be started",
  async (t) => {
    const f = await fixture(t);
    await rm(f.executable, { force: true });
    assert.equal(await f.adapter.isAvailable(f.cwd), false);
    const result = await f.adapter.format([join(f.cwd, "main.go")], {
      cwd: f.cwd,
      mode: "write",
    });
    assert.equal(result.success, false);
    assert.match(result.errors[0].message, /Install the Go toolchain/);
  }
);
