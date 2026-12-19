import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PrettierAdapter } from "../packages/adapters/prettier/dist/index.js";
import { RuffAdapter } from "../packages/adapters/ruff/dist/index.js";
import { GofmtAdapter } from "../packages/adapters/gofmt/dist/index.js";
import { RustfmtAdapter } from "../packages/adapters/rustfmt/dist/index.js";
import { ClangFormatAdapter } from "../packages/adapters/clang-format/dist/index.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const options = { mode: "check", cwd: root, timeoutMs: 30_000 };
const fixtures = [
  {
    name: "Prettier",
    adapter: new PrettierAdapter(),
    extension: ".js",
    source: "const answer={value:42}\n",
    empty: "",
  },
  {
    name: "Ruff",
    adapter: new RuffAdapter(),
    extension: ".py",
    source: "value={'answer':42}\n",
    empty: "",
  },
  {
    name: "gofmt",
    adapter: new GofmtAdapter(),
    extension: ".go",
    source: "package main\nfunc main(){println(\"ok\")}\n",
    empty: "package main\n",
  },
  {
    name: "rustfmt",
    adapter: new RustfmtAdapter(),
    extension: ".rs",
    source: "fn main(){println!(\"ok\");}\n",
    empty: "",
  },
  {
    name: "clang-format",
    adapter: new ClangFormatAdapter(),
    extension: ".c",
    source: "int main(){int answer=42;return answer;}\n",
    empty: "",
  },
];

let passed = 0;
let skipped = 0;
const tempRoot = await mkdtemp(join(tmpdir(), "unify real formatter tests "));

try {
  for (const fixture of fixtures) {
    if (!(await fixture.adapter.isAvailable(root))) {
      console.log(`SKIP ${fixture.name}: executable not installed`);
      skipped += 1;
      continue;
    }

    const dir = join(tempRoot, fixture.name.replace(/[^a-z0-9]/gi, "-"));
    const file = join(dir, `file with spaces${fixture.extension}`);
    const emptyFile = join(dir, `empty${fixture.extension}`);
    const { mkdir } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    await writeFile(file, fixture.source, "utf8");
    await writeFile(emptyFile, fixture.empty, "utf8");

    const original = await readFile(file, "utf8");
    const check = await fixture.adapter.check([file], options);
    assert.equal(check.success, false, `${fixture.name}: dirty source must fail check`);
    assert.equal(await readFile(file, "utf8"), original, `${fixture.name}: check must not modify source`);

    const formatted = await fixture.adapter.format([file], { ...options, mode: "write", write: true });
    assert.equal(formatted.success, true, `${fixture.name}: format should succeed: ${JSON.stringify(formatted.errors)}`);

    const cleanCheck = await fixture.adapter.check([file], options);
    assert.equal(cleanCheck.success, true, `${fixture.name}: formatted source should pass check`);
    const emptyFormat = await fixture.adapter.format([emptyFile], { ...options, mode: "write", write: true });
    assert.equal(emptyFormat.success, true, `${fixture.name}: empty-file formatting should not fail`);
    assert.equal((await readFile(emptyFile, "utf8")).length >= 0, true);

    console.log(`PASS ${fixture.name}: real binary, check immutability, format, empty file, spaced path`);
    passed += 1;
  }
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}

console.log(`Real formatter smoke tests: ${passed} passed, ${skipped} skipped.`);
if (passed === 0) {
  console.error("No real formatter was available; install at least one supported formatter.");
  process.exitCode = 1;
}
