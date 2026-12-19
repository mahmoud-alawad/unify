import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cli = resolve("dist/index.js");

test("CLI scans a multi-language workspace with ignored paths and spaces", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "unify cli multi language "));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const files = [
    ["src/Main.java", "class Main {}"],
    ["scripts/task.rb", "x = 1"],
    ["db/query.sql", "select 1"],
    ["app/Main.kt", "fun main() {}"],
  ];
  for (const [relative, content] of files) {
    const file = join(cwd, relative);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content, "utf8");
  }
  await mkdir(join(cwd, "generated"), { recursive: true });
  await writeFile(join(cwd, "generated", "skip.sql"), "select 2", "utf8");
  await writeFile(
    join(cwd, ".unifyrc.json"),
    JSON.stringify({
      languages: {
        java: { formatter: "google-java-format" },
        ruby: { formatter: "rufo" },
        sql: { formatter: "sqlfluff" },
        kotlin: { formatter: "ktfmt" },
      },
      ignore: ["generated/**"],
    }),
    "utf8"
  );
  const result = spawnSync(process.execPath, [cli, "scan", ".", "--json"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.files.length, 4);
  assert.deepEqual(report.files.map((item) => item.formatter).sort(), [
    "google-java-format",
    "ktfmt",
    "rufo",
    "sqlfluff",
  ]);
  assert.ok(report.files.every((item) => !item.file.includes("generated")));
});
