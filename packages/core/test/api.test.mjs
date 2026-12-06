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
