import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUcf } from "../dist/index.js";

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-api-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, "main.ts");
  await writeFile(file, "const answer=42;\n", "utf8");
  await writeFile(join(cwd, ".ucfrc.json"), JSON.stringify({
    languages: { typescript: { formatter: "test-formatter" } },
  }), "utf8");
  const adapter = {
    name: "test-formatter",
    languages: ["typescript"],
    extensions: [".ts"],
    isAvailable: async () => true,
    supportsFile: async (path) => path.endsWith(".ts"),
    format: async (files) => ({ success: true, formattedFiles: [...files], unchangedFiles: [], errors: [] }),
    check: async (files) => ({ success: true, formattedFiles: [], unchangedFiles: [...files], errors: [] }),
  };
  return { cwd, file, ucf: createUcf({ cwd, adapters: [adapter] }) };
}

test("high-level API scans and resolves files using the project config", async (t) => {
  const f = await fixture(t);
  const result = await f.ucf.scan();
  assert.deepEqual(result.files, [{ file: f.file, formatter: "test-formatter" }]);
  assert.deepEqual(result.issues, []);
  assert.equal(result.config.path, join(f.cwd, ".ucfrc.json"));
});

test("high-level API supports format, check, and single-file targets", async (t) => {
  const f = await fixture(t);
  const formatted = await f.ucf.format();
  assert.equal(formatted.success, true);
  assert.deepEqual(formatted.formattedFiles, [f.file]);
  const checked = await f.ucf.check(f.file);
  assert.equal(checked.success, true);
  assert.deepEqual(checked.unchangedFiles, [f.file]);
});

test("high-level API surfaces unknown formatter configuration as an issue", async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.cwd, ".ucfrc.json"), JSON.stringify({
    languages: { typescript: { formatter: "not-installed" } },
  }), "utf8");
  const result = await f.ucf.scan();
  assert.equal(result.issues[0].code, "UNKNOWN_FORMATTER");
});


test("API resolves a multi-language workspace, ignores configured paths, and handles spaces and empty files", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ucf api multi language "));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const files = [
    join(cwd, "src", "empty file.ts"),
    join(cwd, "scripts", "main.py"),
    join(cwd, "db", "query.sql"),
  ];
  for (const file of files) {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, "", "utf8");
  }
  const ignored = join(cwd, "generated", "skip.sql");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(cwd, "generated"), { recursive: true });
  await writeFile(ignored, "select 1", "utf8");
  await writeFile(join(cwd, ".ucfrc.json"), JSON.stringify({
    languages: {
      typescript: { formatter: "test-ts" },
      python: { formatter: "test-python" },
      sql: { formatter: "test-sql" },
    },
    ignore: ["generated/**"],
  }), "utf8");
  const makeAdapter = (name, extension) => ({
    name, languages: [], extensions: [extension],
    isAvailable: async () => true,
    supportsFile: async (file) => file.toLowerCase().endsWith(extension),
    format: async (items) => ({ success: true, formattedFiles: [...items], unchangedFiles: [], errors: [] }),
    check: async (items) => ({ success: true, formattedFiles: [], unchangedFiles: [...items], errors: [] }),
  });
  const ucf = createUcf({
    cwd,
    adapters: [
      makeAdapter("test-ts", ".ts"),
      makeAdapter("test-python", ".py"),
      makeAdapter("test-sql", ".sql"),
    ],
  });
  const result = await ucf.scan();
  assert.equal(result.files.length, 3);
  assert.deepEqual(result.files.map((item) => item.formatter).sort(), ["test-python", "test-sql", "test-ts"]);
  assert.ok(result.files.some((item) => item.file === files[0]));
  assert.ok(!result.files.some((item) => item.file === ignored));
});
