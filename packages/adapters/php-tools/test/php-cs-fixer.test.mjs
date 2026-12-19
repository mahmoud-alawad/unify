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
import { PhpCsFixerAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-php-cs-fixer-"));
  const bin = join(cwd, "vendor", "bin");
  await mkdir(bin, { recursive: true });
  const log = join(cwd, "calls.jsonl");
  const executable = join(bin, "php-cs-fixer");
  const script = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.UNIFY_TEST_LOG, JSON.stringify(args) + "\\n");
const file = args[args.length - 1] || "";
if (file.endsWith("dirty.php") && args.includes("--dry-run")) process.exit(8);
if (file.endsWith("broken.php")) { process.stderr.write("invalid PHP"); process.exit(2); }
process.exit(0);
`;
  await writeFile(executable, script, "utf8");
  await chmod(executable, 0o755);
  const original = process.env.UNIFY_TEST_LOG;
  process.env.UNIFY_TEST_LOG = log;
  t.after(async () => {
    if (original === undefined) delete process.env.UNIFY_TEST_LOG;
    else process.env.UNIFY_TEST_LOG = original;
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, log, executable, adapter: new PhpCsFixerAdapter() };
}

testPosix(
  "advertises PHP support and checks availability from Composer vendor/bin",
  async (t) => {
    const f = await fixture(t);
    assert.equal(f.adapter.name, "php-cs-fixer");
    assert.deepEqual(f.adapter.languages, ["php"]);
    assert.deepEqual(f.adapter.extensions, [".php"]);
    assert.equal(await f.adapter.supportsFile("src/App.PHP", f.cwd), true);
    assert.equal(
      await f.adapter.supportsFile("src/template.blade.php", f.cwd),
      false
    );
    assert.equal(await f.adapter.supportsFile("src/app.php.txt", f.cwd), false);
    assert.equal(await f.adapter.isAvailable(f.cwd), true);
  }
);

testPosix(
  "format invokes the executable separately for each file",
  async (t) => {
    const f = await fixture(t);
    const files = [join(f.cwd, "A.php"), join(f.cwd, "B.php")];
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
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], ["fix", files[0]]);
    assert.deepEqual(calls[1], ["fix", files[1]]);
  }
);

testPosix(
  "check uses dry-run and reports files needing formatting",
  async (t) => {
    const f = await fixture(t);
    const clean = join(f.cwd, "clean.php");
    const dirty = join(f.cwd, "dirty.php");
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
    assert.ok(
      calls.every(
        (args) => args.includes("--dry-run") && args.includes("--diff")
      )
    );
  }
);

testPosix(
  "reports formatter failures against the corresponding file",
  async (t) => {
    const f = await fixture(t);
    const broken = join(f.cwd, "broken.php");
    const result = await f.adapter.format([broken], {
      cwd: f.cwd,
      mode: "write",
      write: true,
    });
    assert.equal(result.success, false);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].file, broken);
    assert.match(result.errors[0].message, /invalid PHP/);
    assert.equal(result.errors[0].code, 2);
  }
);

testPosix(
  "does not invoke a shell when paths contain shell metacharacters",
  async (t) => {
    const f = await fixture(t);
    const marker = join(f.cwd, "should-not-exist.php");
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
    assert.equal(calls[0][1], resolve(file));
  }
);

testPosix(
  "returns a successful empty result without starting the formatter",
  async (t) => {
    const f = await fixture(t);
    const result = await f.adapter.check([], { cwd: f.cwd, mode: "check" });
    assert.deepEqual(result, {
      success: true,
      formattedFiles: [],
      unchangedFiles: [],
      errors: [],
    });
    await assert.rejects(access(f.log));
  }
);

testPosix(
  "returns an actionable error when the Composer binary is missing",
  async (t) => {
    const f = await fixture(t);
    await rm(f.executable, { force: true });
    assert.equal(await f.adapter.isAvailable(f.cwd), false);
    const result = await f.adapter.format([join(f.cwd, "Missing.php")], {
      cwd: f.cwd,
      mode: "write",
      write: true,
    });
    assert.equal(result.success, false);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].message, /Could not start PHP-CS-Fixer/);
  }
);

testPosix(
  "finds the Composer executable in a workspace parent directory",
  async (t) => {
    const f = await fixture(t);
    const nested = join(f.cwd, "packages", "api");
    await mkdir(nested, { recursive: true });
    assert.equal(await f.adapter.isAvailable(nested), true);
    const file = join(nested, "Nested.php");
    const result = await f.adapter.format([file], {
      cwd: nested,
      mode: "write",
    });
    assert.equal(result.success, true);
    assert.deepEqual(result.formattedFiles, [file]);
    const calls = (await readFile(f.log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(calls[0], ["fix", file]);
  }
);
