import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  chmod,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { ClangFormatAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-clang-format-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  const executable = join(bin, "clang-format");
  const script = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") { process.stdout.write("clang-format version 19.1.0"); process.exit(0); }
const file = args[args.length - 1];
const source = fs.readFileSync(file, "utf8");
const formatted = source.replace(/int  main/g, "int main").replace(/;\\s*$/, ";\\n");
if (args.includes("-i")) fs.writeFileSync(file, formatted);
else process.stdout.write(formatted);
`;
  await writeFile(executable, script, "utf8");
  await chmod(executable, 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = bin + delimiter + oldPath;
  t.after(async () => {
    process.env.PATH = oldPath;
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, adapter: new ClangFormatAdapter() };
}

testPosix(
  "detects C and C++ source/header files and reports clang-format version",
  async (t) => {
    const f = await fixture(t);
    assert.equal(await f.adapter.supportsFile("src/main.c", f.cwd), true);
    assert.equal(await f.adapter.supportsFile("include/main.hpp", f.cwd), true);
    assert.equal(await f.adapter.supportsFile("src/main.ts", f.cwd), false);
    assert.equal(await f.adapter.isAvailable(f.cwd), true);
    assert.equal(
      await f.adapter.getVersion(f.cwd),
      "clang-format version 19.1.0"
    );
  }
);

testPosix("formats source files in place", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "main.c");
  await writeFile(file, "int  main(){return 0;}", "utf8");
  const result = await f.adapter.format([file], { cwd: f.cwd, mode: "write" });
  assert.equal(result.success, true);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.equal(await readFile(file, "utf8"), "int main(){return 0;}");
});

testPosix("check reports a diff without modifying the source", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "main.cpp");
  const original = "int  main(){return 0;}";
  await writeFile(file, original, "utf8");
  const result = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(result.success, false);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.ok(result.diffs[0].diff.startsWith("--- a/"));
  assert.equal(await readFile(file, "utf8"), original);
});
