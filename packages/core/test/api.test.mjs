import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createUnify } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-api-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, "main.ts");
  await writeFile(file, "const answer=42;\n", "utf8");
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: { typescript: { formatter: "test-formatter" } },
    }),
    "utf8"
  );
  const adapter = {
    name: "test-formatter",
    languages: ["typescript"],
    extensions: [".ts"],
    isAvailable: async () => true,
    supportsFile: async (path) => path.endsWith(".ts"),
    format: async (files) => ({
      success: true,
      formattedFiles: [...files],
      unchangedFiles: [],
      errors: [],
    }),
    check: async (files) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...files],
      errors: [],
    }),
  };
  return { cwd, file, unify: createUnify({ cwd, adapters: [adapter] }) };
}

test("high-level API scans and resolves files using the project config", async (t) => {
  const f = await fixture(t);
  const result = await f.unify.scan();
  assert.deepEqual(result.files, [
    { file: f.file, formatter: "test-formatter" },
  ]);
  assert.deepEqual(result.issues, []);
  assert.equal(result.config.path, join(f.cwd, ".unifyrc.json"));
});

test("high-level API supports format, check, and single-file targets", async (t) => {
  const f = await fixture(t);
  const formatted = await f.unify.format();
  assert.equal(formatted.success, true);
  assert.deepEqual(formatted.formattedFiles, [f.file]);
  const checked = await f.unify.check(f.file);
  assert.equal(checked.success, true);
  assert.deepEqual(checked.unchangedFiles, [f.file]);
});

test("high-level API surfaces unknown formatter configuration as an issue", async (t) => {
  const f = await fixture(t);
  await writeFile(
    join(f.cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: { typescript: { formatter: "not-installed" } },
    }),
    "utf8"
  );
  const result = await f.unify.scan();
  assert.equal(result.issues[0].code, "UNKNOWN_FORMATTER");
});

test("API resolves a multi-language workspace, ignores configured paths, and handles spaces and empty files", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "unify api multi language "));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const files = [
    join(cwd, "src", "empty file.ts"),
    join(cwd, "scripts", "main.py"),
    join(cwd, "db", "query.sql"),
  ];
  for (const file of files) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "", "utf8");
  }
  const ignored = join(cwd, "generated", "skip.sql");
  await mkdir(join(cwd, "generated"), { recursive: true });
  await writeFile(ignored, "select 1", "utf8");
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: {
        typescript: { formatter: "test-ts" },
        python: { formatter: "test-python" },
        sql: { formatter: "test-sql" },
      },
      ignore: ["generated/**"],
    }),
    "utf8"
  );
  const makeAdapter = (name, extension) => ({
    name,
    languages: [],
    extensions: [extension],
    isAvailable: async () => true,
    supportsFile: async (file) => file.toLowerCase().endsWith(extension),
    format: async (items) => ({
      success: true,
      formattedFiles: [...items],
      unchangedFiles: [],
      errors: [],
    }),
    check: async (items) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...items],
      errors: [],
    }),
  });
  const unify = createUnify({
    cwd,
    adapters: [
      makeAdapter("test-ts", ".ts"),
      makeAdapter("test-python", ".py"),
      makeAdapter("test-sql", ".sql"),
    ],
  });
  const result = await unify.scan();
  assert.equal(result.files.length, 3);
  assert.deepEqual(result.files.map((item) => item.formatter).sort(), [
    "test-python",
    "test-sql",
    "test-ts",
  ]);
  assert.ok(result.files.some((item) => item.file === files[0]));
  assert.ok(!result.files.some((item) => item.file === ignored));
});

test("single-file API calls use the nearest config while keeping the workspace execution root", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "unify-api-nested-config-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const nested = join(cwd, "packages", "app");
  await mkdir(join(nested, "src"), { recursive: true });
  const file = join(nested, "src", "app.ts");
  await writeFile(file, "const x=1;", "utf8");
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: { typescript: { formatter: "root-formatter" } },
    }),
    "utf8"
  );
  await writeFile(
    join(nested, ".unifyrc.json"),
    JSON.stringify({
      languages: { typescript: { formatter: "nested-formatter" } },
    }),
    "utf8"
  );
  const makeAdapter = (name) => ({
    name,
    languages: ["typescript"],
    extensions: [".ts"],
    isAvailable: async (projectCwd) => projectCwd === dirname(file),
    supportsFile: async (path) => path.endsWith(".ts"),
    format: async (files) => ({
      success: true,
      formattedFiles: [...files],
      unchangedFiles: [],
      errors: [],
    }),
    check: async (files) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...files],
      errors: [],
    }),
  });
  const unify = createUnify({
    cwd,
    adapters: [makeAdapter("root-formatter"), makeAdapter("nested-formatter")],
  });
  const result = await unify.scan(file);
  assert.equal(result.cwd, dirname(file));
  assert.equal(result.config.path, join(nested, ".unifyrc.json"));
  assert.deepEqual(result.files, [{ file, formatter: "nested-formatter" }]);
  const formatted = await unify.format(file);
  assert.equal(formatted.success, true);
  assert.deepEqual(formatted.formattedFiles, [file]);
});
