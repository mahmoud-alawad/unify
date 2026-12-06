import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, detectLanguage, resolveFiles, runFormatters, scanFiles, createUnifiedDiff } from "../dist/index.js";

function adapter(name, extensions) {
  const run = async (files) => ({ success: true, formattedFiles: [...files], unchangedFiles: [], errors: [] });
  return {
    name, extensions, languages: [],
    isAvailable: async () => true,
    format: async (files) => run(files),
    check: async (files) => ({ success: true, formattedFiles: [], unchangedFiles: [...files], errors: [] }),
    supportsFile: async (file) => extensions.some((extension) => file.toLowerCase().endsWith(extension)),
  };
}

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "ucf-core-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

test("loads nearest config and validates its schema", async (t) => {
  const cwd = await fixture(t);
  await writeFile(join(cwd, ".ucfrc.json"), JSON.stringify({
    languages: { typescript: { formatter: "prettier" } },
    ignore: ["generated/**"],
  }));
  const loaded = await loadConfig({ cwd });
  assert.equal(loaded.config.languages?.typescript?.formatter, "prettier");
  assert.deepEqual(loaded.config.ignore, ["generated/**"]);
  assert.ok(loaded.path?.endsWith(".ucfrc.json"));
});

test("reports malformed JSON and invalid config fields", async (t) => {
  const cwd = await fixture(t);
  await writeFile(join(cwd, ".ucfrc.json"), "{");
  await assert.rejects(loadConfig({ cwd }), /Invalid JSON/);
  await writeFile(join(cwd, ".ucfrc.json"), JSON.stringify({ languages: { php: { formatter: "" } } }));
  await assert.rejects(loadConfig({ cwd }), /formatter must be a non-empty string/);
});

test("detects compound and common file language identifiers", () => {
  assert.equal(detectLanguage("resources/views/home.blade.php"), "blade");
  assert.equal(detectLanguage("src/App.tsx"), "typescript");
  assert.equal(detectLanguage("Dockerfile"), "dockerfile");
  assert.equal(detectLanguage("unknown.fileext"), null);
});

test("uses explicit language mapping and reports unknown formatter", async () => {
  const prettier = adapter("prettier", [".ts"]);
  const php = adapter("php-cs-fixer", [".php"]);
  const resolved = await resolveFiles(["src/a.ts", "src/a.php"], [prettier, php], {
    languages: { typescript: { formatter: "prettier" }, php: { formatter: "missing" } },
  }, process.cwd());
  assert.deepEqual(resolved.byAdapter.get(prettier), ["src/a.ts"]);
  assert.equal(resolved.issues[0]?.code, "UNKNOWN_FORMATTER");
});

test("reports ambiguous adapter capability instead of choosing arbitrarily", async () => {
  const one = adapter("one", [".js"]);
  const two = adapter("two", [".js"]);
  const resolved = await resolveFiles(["src/index.js"], [one, two], {}, process.cwd());
  assert.equal(resolved.issues[0]?.code, "FORMATTER_CONFLICT");
  assert.equal(resolved.byAdapter.size, 0);
});

test("scanner applies default ignores and gitignore-style glob patterns at any depth", async (t) => {
  const cwd = await fixture(t);
  await mkdir(join(cwd, "src"), { recursive: true });
  await mkdir(join(cwd, "packages", "nested", "node_modules", "pkg"), { recursive: true });
  await mkdir(join(cwd, "src", "generated"), { recursive: true });
  await writeFile(join(cwd, "src", "keep.ts"), "");
  await writeFile(join(cwd, "src", "generated.ts"), "");
  await writeFile(join(cwd, "src", "generated", "skip.ts"), "");
  await writeFile(join(cwd, "packages", "nested", "node_modules", "pkg", "skip.ts"), "");
  const files = await scanFiles({ cwd, ignore: ["**/generated.*", "src/generated/**"] });
  assert.deepEqual(files, [join(cwd, "src", "keep.ts")]);
});

test("runner aggregates adapter results and resolution issues", async () => {
  const formatter = adapter("prettier", [".ts"]);
  const result = await runFormatters(new Map([[formatter, ["a.ts"]]]), {
    cwd: process.cwd(), mode: "write",
  }, [{ file: "b.ts", code: "UNKNOWN_FORMATTER", message: "unknown" }]);
  assert.equal(result.success, false);
  assert.deepEqual(result.formattedFiles, ["a.ts"]);
  assert.equal(result.adapterResults[0]?.adapter, "prettier");
  assert.equal(result.issues.length, 1);
});

test("creates a unified diff without changing the source", () => {
  const diff = createUnifiedDiff("src/app.ts", "const x=1;\n", "const x = 1;\n");
  assert.match(diff, /^--- a\\/src\\/app\\.ts/m);
  assert.match(diff, /^-const x=1;$/m);
  assert.match(diff, /^\\+const x = 1;$/m);
});
