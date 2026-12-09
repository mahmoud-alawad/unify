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
import { delimiter, join, resolve } from "node:path";
import { RuffAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-ruff-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  const log = join(cwd, "calls.jsonl");
  const executable = join(bin, "ruff");
  const script = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.UCF_RUFF_TEST_LOG, JSON.stringify(args) + "\\n");
if (args.length === 1 && args[0] === "--version") { process.stdout.write("ruff 0.9.0"); process.exit(0); }
const file = args[args.length - 1] || "";
if (args.includes("--check") && file.endsWith("dirty.py")) { process.stdout.write("Would reformat: " + file + "\\n"); process.exit(1); }
if (file.endsWith("broken.py")) { process.stderr.write("invalid Python syntax"); process.exit(2); }
process.exit(0);
`;
  await writeFile(executable, script, "utf8");
  await chmod(executable, 0o755);
  const oldPath = process.env.PATH;
  const oldLog = process.env.UCF_RUFF_TEST_LOG;
  process.env.PATH = bin + delimiter + oldPath;
  process.env.UCF_RUFF_TEST_LOG = log;
  t.after(async () => {
    process.env.PATH = oldPath;
    if (oldLog === undefined) delete process.env.UCF_RUFF_TEST_LOG;
    else process.env.UCF_RUFF_TEST_LOG = oldLog;
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, log, executable, adapter: new RuffAdapter() };
}

testPosix(
  "detects Python .py and .pyi files and finds Ruff on PATH",
  async (t) => {
    const f = await fixture(t);
    assert.equal(f.adapter.name, "ruff");
    assert.deepEqual(f.adapter.languages, ["python"]);
    assert.deepEqual(f.adapter.extensions, [".py", ".pyi"]);
    assert.equal(await f.adapter.supportsFile("src/main.py", f.cwd), true);
    assert.equal(await f.adapter.supportsFile("stubs/api.pyi", f.cwd), true);
    assert.equal(await f.adapter.supportsFile("src/main.py.txt", f.cwd), false);
    assert.equal(await f.adapter.isAvailable(f.cwd), true);
  }
);

testPosix(
  "format invokes ruff format for every Python source file",
  async (t) => {
    const f = await fixture(t);
    const files = [join(f.cwd, "main.py"), join(f.cwd, "api.pyi")];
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
    assert.deepEqual(calls, [
      ["--version"],
      ["format", files[0]],
      ["format", files[1]],
    ]);
  }
);

testPosix(
  "check uses ruff format --check and reports files that need formatting",
  async (t) => {
    const f = await fixture(t);
    const clean = join(f.cwd, "clean.py");
    const dirty = join(f.cwd, "dirty.py");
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
      ["--version"],
      ["format", "--check", clean],
      ["format", "--check", dirty],
    ]);
  }
);

testPosix("reports Ruff diagnostics against the affected file", async (t) => {
  const f = await fixture(t);
  const broken = join(f.cwd, "broken.py");
  const result = await f.adapter.format([broken], {
    cwd: f.cwd,
    mode: "write",
    write: true,
  });
  assert.equal(result.success, false);
  assert.equal(result.errors[0].file, broken);
  assert.match(result.errors[0].message, /invalid Python syntax/);
  assert.equal(result.errors[0].code, 2);
});

testPosix("passes paths as arguments without invoking a shell", async (t) => {
  const f = await fixture(t);
  const marker = join(f.cwd, "should-not-exist.py");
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
  assert.deepEqual(calls[1], ["format", resolve(file)]);
});

testPosix(
  "returns an empty successful result without starting Ruff",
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
  "provides an actionable message when Ruff cannot be started",
  async (t) => {
    const f = await fixture(t);
    await rm(f.executable, { force: true });
    assert.equal(await f.adapter.isAvailable(f.cwd), false);
    const result = await f.adapter.format([join(f.cwd, "main.py")], {
      cwd: f.cwd,
      mode: "write",
    });
    assert.equal(result.success, false);
    assert.match(
      result.errors[0].message,
      /Install it with your Python environment/
    );
  }
);
