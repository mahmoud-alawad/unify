import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadConfig,
  detectLanguage,
  fileExtension,
  resolveFiles,
  runFormatters,
  scanFiles,
  createUnifiedDiff,
} from "../dist/index.js";

function adapter(name, extensions) {
  const run = async (files) => ({
    success: true,
    formattedFiles: [...files],
    unchangedFiles: [],
    errors: [],
  });
  return {
    name,
    extensions,
    languages: [],
    isAvailable: async () => true,
    format: async (files) => run(files),
    check: async (files) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...files],
      errors: [],
    }),
    supportsFile: async (file) =>
      extensions.some((extension) => file.toLowerCase().endsWith(extension)),
  };
}

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-core-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

test("loads nearest config and validates its schema", async (t) => {
  const cwd = await fixture(t);
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: { typescript: { formatter: "prettier" } },
      ignore: ["generated/**"],
    })
  );
  const loaded = await loadConfig({ cwd });
  assert.equal(loaded.config.languages?.typescript?.formatter, "prettier");
  assert.deepEqual(loaded.config.ignore, ["generated/**"]);
  assert.ok(loaded.path?.endsWith(".unifyrc.json"));
});

test("reports malformed JSON and invalid config fields", async (t) => {
  const cwd = await fixture(t);
  await writeFile(join(cwd, ".unifyrc.json"), "{");
  await assert.rejects(loadConfig({ cwd }), /Invalid JSON/);
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({ languages: { php: { formatter: "" } } })
  );
  await assert.rejects(
    loadConfig({ cwd }),
    /formatter must be a non-empty string/
  );
});

test("detects compound and common file language identifiers", () => {
  assert.equal(detectLanguage("resources/views/home.blade.php"), "blade");
  assert.equal(detectLanguage("src/App.tsx"), "typescript");
  assert.equal(detectLanguage("Dockerfile"), "dockerfile");
  assert.equal(detectLanguage("tasks.rake"), "ruby");
  assert.equal(detectLanguage("src/Thing.cxx"), "cpp");
  assert.equal(detectLanguage("unknown.fileext"), null);
});

test("uses explicit language mapping and reports unknown formatter", async () => {
  const prettier = adapter("prettier", [".ts"]);
  const php = adapter("php-cs-fixer", [".php"]);
  const resolved = await resolveFiles(
    ["src/a.ts", "src/a.php"],
    [prettier, php],
    {
      languages: {
        typescript: { formatter: "prettier" },
        php: { formatter: "missing" },
      },
    },
    process.cwd()
  );
  assert.deepEqual(resolved.byAdapter.get(prettier), ["src/a.ts"]);
  assert.equal(resolved.issues[0]?.code, "UNKNOWN_FORMATTER");
});

test("reports ambiguous adapter capability instead of choosing arbitrarily", async () => {
  const one = adapter("one", [".js"]);
  const two = adapter("two", [".js"]);
  const resolved = await resolveFiles(
    ["src/index.js"],
    [one, two],
    {},
    process.cwd()
  );
  assert.equal(resolved.issues[0]?.code, "FORMATTER_CONFLICT");
  assert.equal(resolved.byAdapter.size, 0);
});

test("scanner applies default ignores and gitignore-style glob patterns at any depth", async (t) => {
  const cwd = await fixture(t);
  await mkdir(join(cwd, "src"), { recursive: true });
  await mkdir(join(cwd, "packages", "nested", "node_modules", "pkg"), {
    recursive: true,
  });
  await mkdir(join(cwd, "src", "generated"), { recursive: true });
  await writeFile(join(cwd, "src", "keep.ts"), "");
  await writeFile(join(cwd, "src", "generated.ts"), "");
  await writeFile(join(cwd, "src", "generated", "skip.ts"), "");
  await writeFile(
    join(cwd, "packages", "nested", "node_modules", "pkg", "skip.ts"),
    ""
  );
  const files = await scanFiles({
    cwd,
    ignore: ["**/generated.*", "src/generated/**"],
  });
  assert.deepEqual(files, [join(cwd, "src", "keep.ts")]);
});

test("runner aggregates adapter results and resolution issues", async () => {
  const formatter = adapter("prettier", [".ts"]);
  const result = await runFormatters(
    new Map([[formatter, ["a.ts"]]]),
    {
      cwd: process.cwd(),
      mode: "write",
    },
    [{ file: "b.ts", code: "UNKNOWN_FORMATTER", message: "unknown" }]
  );
  assert.equal(result.success, false);
  assert.deepEqual(result.formattedFiles, ["a.ts"]);
  assert.equal(result.adapterResults[0]?.adapter, "prettier");
  assert.equal(result.issues.length, 1);
});

test("creates a unified diff without changing the source", () => {
  const diff = createUnifiedDiff(
    "src/app.ts",
    "const x=1;\n",
    "const x = 1;\n"
  );
  assert.match(diff, /^--- a\/src\/app\.ts/m);
  assert.match(diff, /^-const x=1;$/m);
  assert.match(diff, /^\+const x = 1;$/m);
});

test("runner executes formatter groups with bounded concurrency and reports progress", async () => {
  let active = 0;
  let maximum = 0;
  const events = [];
  const makeSlowAdapter = (name) => ({
    name,
    extensions: [],
    languages: [],
    isAvailable: async () => true,
    format: async (files) => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 25));
      active--;
      return {
        success: true,
        formattedFiles: [...files],
        unchangedFiles: [],
        errors: [],
      };
    },
    check: async (files) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...files],
      errors: [],
    }),
  });
  const first = makeSlowAdapter("first");
  const second = makeSlowAdapter("second");
  const third = makeSlowAdapter("third");
  const result = await runFormatters(
    new Map([
      [first, ["a.ts"]],
      [second, ["b.py"]],
      [third, ["c.rs"]],
    ]),
    {
      cwd: process.cwd(),
      mode: "write",
      concurrency: 2,
      onProgress: (event) => events.push(event),
    }
  );
  assert.equal(result.success, true);
  assert.equal(maximum, 2);
  assert.deepEqual(result.formattedFiles.sort(), ["a.ts", "b.py", "c.rs"]);
  assert.equal(events.filter((event) => event.status === "started").length, 3);
  assert.equal(
    events.filter((event) => event.status === "completed").length,
    3
  );
  assert.equal(events.at(-1).completed, 3);
});

test("runner clamps concurrency and preserves sequential default", async () => {
  let active = 0;
  let maximum = 0;
  const makeAdapter = (name) => ({
    name,
    extensions: [],
    languages: [],
    isAvailable: async () => true,
    format: async (files) => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return {
        success: true,
        formattedFiles: [...files],
        unchangedFiles: [],
        errors: [],
      };
    },
    check: async (files) => ({
      success: true,
      formattedFiles: [],
      unchangedFiles: [...files],
      errors: [],
    }),
  });
  await runFormatters(
    new Map([
      [makeAdapter("a"), ["a"]],
      [makeAdapter("b"), ["b"]],
    ]),
    { cwd: process.cwd(), mode: "write" }
  );
  assert.equal(maximum, 1);
});

test("detects compound template extensions", () => {
  assert.equal(fileExtension("Views\\Home.BLADE.php"), ".blade.php");
  assert.equal(fileExtension("a/b.html.twig"), ".twig");
  assert.equal(detectLanguage("templates/base.html.twig"), "twig");
  assert.equal(detectLanguage("templates/a.twig"), "twig");
  assert.equal(detectLanguage("app/User.php"), "php");
});
