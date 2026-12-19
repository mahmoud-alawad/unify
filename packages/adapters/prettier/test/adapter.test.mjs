import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrettierAdapter } from "../dist/index.js";

async function fixture(t, implementation = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-prettier-"));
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
  const cwd = await mkdtemp(join(tmpdir(), "unify-prettier-missing-"));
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

test("falls back to a shared Prettier only when the project has none", async (t) => {
  const shared = await fixture(t);
  const empty = await mkdtemp(join(tmpdir(), "unify-prettier-empty-"));
  t.after(() => rm(empty, { recursive: true, force: true }));
  await writeFile(
    join(empty, "package.json"),
    JSON.stringify({ private: true })
  );
  assert.equal(await new PrettierAdapter().isAvailable(empty), false);
  const adapter = new PrettierAdapter(() => [shared.cwd]);
  assert.equal(await adapter.isAvailable(empty), true);
});

test("falls back to a globally installed Prettier when the project has none", async (t) => {
  const project = await mkdtemp(join(tmpdir(), "unify-prettier-noproj-"));
  const globalParent = await mkdtemp(join(tmpdir(), "unify-prettier-global-"));
  const globalRoot = join(globalParent, "node_modules");
  t.after(() => rm(project, { recursive: true, force: true }));
  t.after(() => rm(globalParent, { recursive: true, force: true }));
  await writeFile(join(project, "package.json"), "{}");
  const dir = join(globalRoot, "prettier");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      name: "prettier",
      version: "9.9.9",
      type: "module",
      exports: "./index.js",
    })
  );
  await writeFile(
    join(dir, "index.js"),
    "export async function format(s){return s}\nexport async function resolveConfig(){return {}}\nexport async function getFileInfo(){return {inferredParser:'babel',ignored:false}}\nexport const version='9.9.9';\n"
  );
  const previous = process.env.NODE_PATH;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_PATH;
    else process.env.NODE_PATH = previous;
  });
  const adapter = new PrettierAdapter();
  process.env.NODE_PATH = globalRoot;
  assert.equal(await adapter.isAvailable(project), true);
  assert.equal(await adapter.getVersion(project), "9.9.9");
});

test("honors the nearest .prettierignore", async (t) => {
  const f = await fixture(t);
  // The mock getFileInfo only reports `ignored` for names containing "ignored";
  // assert the adapter forwards the discovered ignore file to Prettier.
  const { writeFile: write } = await import("node:fs/promises");
  await write(join(f.cwd, ".prettierignore"), "gen/\n");
  await write(
    join(f.cwd, "node_modules", "prettier", "index.js"),
    "export async function format(s){return s}\nexport async function resolveConfig(){return {}}\nexport async function getFileInfo(file,o){return {inferredParser:'babel',ignored:o.ignorePath?.endsWith('.prettierignore')&&file.includes('gen')}}\n"
  );
  assert.equal(
    await f.adapter.isIgnored(join(f.cwd, "gen", "x.js"), f.cwd),
    true
  );
  assert.equal(
    await f.adapter.supportsFile(join(f.cwd, "gen", "x.js"), f.cwd),
    false
  );
  assert.equal(
    await f.adapter.isIgnored(join(f.cwd, "src", "x.js"), f.cwd),
    false
  );
});
