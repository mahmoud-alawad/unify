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
import { RustfmtAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-rustfmt-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  const log = join(cwd, "calls.jsonl");
  const executable = join(bin, "rustfmt");
  const script = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.UNIFY_RUSTFMT_TEST_LOG, JSON.stringify(args) + "\\n");
const file = args[args.length - 1] || "";
if (args.length === 1 && args[0] === "--version") { process.stdout.write("rustfmt 1.8.0"); process.exit(0); }
if (file.endsWith("dirty.rs") && args.includes("--check")) process.exit(1);
if (file.endsWith("broken.rs")) { process.stderr.write("failed to parse Rust source"); process.exit(2); }
process.exit(0);
`;
  await writeFile(executable, script, "utf8");
  await chmod(executable, 0o755);
  const oldPath = process.env.PATH;
  const oldCargoHome = process.env.CARGO_HOME;
  const oldLog = process.env.UNIFY_RUSTFMT_TEST_LOG;
  delete process.env.CARGO_HOME;
  process.env.PATH = bin;
  process.env.UNIFY_RUSTFMT_TEST_LOG = log;
  t.after(async () => {
    if (oldPath === undefined) delete process.env.PATH;
    else process.env.PATH = oldPath;
    if (oldCargoHome === undefined) delete process.env.CARGO_HOME;
    else process.env.CARGO_HOME = oldCargoHome;
    if (oldLog === undefined) delete process.env.UNIFY_RUSTFMT_TEST_LOG;
    else process.env.UNIFY_RUSTFMT_TEST_LOG = oldLog;
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, log, executable, adapter: new RustfmtAdapter() };
}

testPosix("detects Rust source files and finds rustfmt on PATH", async (t) => {
  const f = await fixture(t);
  assert.equal(f.adapter.name, "rustfmt");
  assert.deepEqual(f.adapter.languages, ["rust"]);
  assert.deepEqual(f.adapter.extensions, [".rs"]);
  assert.equal(await f.adapter.supportsFile("src/main.rs", f.cwd), true);
  assert.equal(await f.adapter.supportsFile("src/lib.RS", f.cwd), true);
  assert.equal(await f.adapter.supportsFile("src/main.rs.txt", f.cwd), false);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
});

testPosix(
  "format invokes rustfmt separately for every source file",
  async (t) => {
    const f = await fixture(t);
    const files = [join(f.cwd, "src", "main.rs"), join(f.cwd, "src", "lib.rs")];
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
    assert.deepEqual(calls, [[files[0]], [files[1]]]);
  }
);

testPosix(
  "check uses --check and reports files that need formatting",
  async (t) => {
    const f = await fixture(t);
    const clean = join(f.cwd, "clean.rs");
    const dirty = join(f.cwd, "dirty.rs");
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
    assert.deepEqual(calls, [
      ["--check", clean],
      ["--check", dirty],
      ["--emit", "stdout", dirty],
    ]);
  }
);

testPosix(
  "reports rustfmt diagnostics against the affected file",
  async (t) => {
    const f = await fixture(t);
    const broken = join(f.cwd, "broken.rs");
    const result = await f.adapter.format([broken], {
      cwd: f.cwd,
      mode: "write",
      write: true,
    });
    assert.equal(result.success, false);
    assert.equal(result.errors[0].file, broken);
    assert.match(result.errors[0].message, /failed to parse Rust source/);
    assert.equal(result.errors[0].code, 2);
  }
);

testPosix("passes paths as arguments without invoking a shell", async (t) => {
  const f = await fixture(t);
  const marker = join(f.cwd, "should-not-exist.rs");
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
  assert.deepEqual(calls[0], [resolve(file)]);
});

testPosix(
  "returns an empty successful result without starting rustfmt",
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
  "provides an actionable message when rustfmt cannot be started",
  async (t) => {
    const f = await fixture(t);
    await rm(f.executable, { force: true });
    assert.equal(await f.adapter.isAvailable(f.cwd), false);
    const result = await f.adapter.format([join(f.cwd, "main.rs")], {
      cwd: f.cwd,
      mode: "write",
    });
    assert.equal(result.success, false);
    assert.match(result.errors[0].message, /Install Rust with rustup/);
  }
);
