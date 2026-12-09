import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrettierAdapter } from "../dist/index.js";

async function fixture(t, implementation = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-prettier-"));
  const prettierDir = join(cwd, "node_modules", "prettier");
  await mkdir(prettierDir, { recursive: true });
  await writeFile(join(cwd, "package.json"), JSON.stringify({ private: true }));
  await writeFile(
    join(prettierDir, "package.json"),
    JSON.stringify({
      name: "prettier",
      version: "3.0.0",
      type: "module",
      exports: "./index.js",
    })
  );
  const mockSource = [
    "export async function format(source, options) {",
    implementation.formatBody ??
      "return source.trimEnd() + String.fromCharCode(10);",
    "}",
    "export async function resolveConfig() { return {}; }",
    "export async function getFileInfo(file) {",
    '  return { inferredParser: file.endsWith(".unknown") ? null : "babel", ignored: file.includes("ignored") };',
    "}",
    "",
  ].join("\n");
  await writeFile(join(prettierDir, "index.js"), mockSource, "utf8");
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, adapter: new PrettierAdapter() };
}

test("discovers project-local Prettier and parser support", async (t) => {
  const f = await fixture(t);
  assert.equal(await f.adapter.isAvailable(f.cwd), true);
  assert.equal(await f.adapter.supportsFile("src/app.ts", f.cwd), true);
  assert.equal(await f.adapter.supportsFile("src/app.unknown", f.cwd), false);
  assert.equal(await f.adapter.supportsFile("src/ignored.ts", f.cwd), false);
});

test("formats files using project-local Prettier", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "app.ts");
  await writeFile(file, "const answer = 42;   ", "utf8");
  const result = await f.adapter.format([file], { cwd: f.cwd, mode: "write" });
  assert.equal(result.success, true);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.equal(await readFile(file, "utf8"), "const answer = 42;\n");
});

test("check reports files that Prettier would change without writing them", async (t) => {
  const f = await fixture(t);
  const file = join(f.cwd, "app.ts");
  await writeFile(file, "const answer = 42;   ", "utf8");
  const result = await f.adapter.check([file], { cwd: f.cwd, mode: "check" });
  assert.equal(result.success, false);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.match(result.diffs?.[0]?.diff ?? "", /-const answer = 42;   /);
  assert.match(result.diffs?.[0]?.diff ?? "", /\+const answer = 42;/);
  assert.equal(await readFile(file, "utf8"), "const answer = 42;   ");
});

test("returns a useful diagnostic when project-local Prettier is missing", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-prettier-missing-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const adapter = new PrettierAdapter();
  assert.equal(await adapter.isAvailable(cwd), false);
  const result = await adapter.format(["file.ts"], { cwd, mode: "write" });
  assert.equal(result.success, false);
  assert.match(result.errors[0].message, /Prettier is not installed/);
});

test("formats a source range through Prettier's range options", async (t) => {
  const f = await fixture(t, {
    formatBody:
      'return source.slice(0, options.rangeStart) + "FORMATTED" + source.slice(options.rangeEnd);',
  });
  const file = join(f.cwd, "app.ts");
  await writeFile(file, "const first = 1; const second = 2;", "utf8");
  const result = await f.adapter.formatRange(
    file,
    { startOffset: 0, endOffset: 16 },
    {
      cwd: f.cwd,
      mode: "write",
    }
  );
  assert.equal(result.success, true);
  assert.deepEqual(result.formattedFiles, [file]);
  assert.equal(await readFile(file, "utf8"), "FORMATTED const second = 2;");
});
