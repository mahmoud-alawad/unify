import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cli = resolve("dist/index.js");

test("CLI lists the new language adapters in JSON", () => {
  const result = spawnSync(process.execPath, [cli, "languages", "--json"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const names = report.languages.map((item) => item.formatter);
  for (const name of ["google-java-format", "rufo", "sqlfluff", "ktfmt"]) {
    assert.ok(names.includes(name), `Missing adapter ${name}`);
  }
});

test("CLI documents concurrency and progress options", () => {
  const result = spawnSync(process.execPath, [cli, "--help"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--concurrency N/);
  assert.match(result.stdout, /--progress/);
});

test("CLI rejects invalid concurrency values", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-concurrency-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const result = spawnSync(
    process.execPath,
    [cli, "scan", ".", "--concurrency", "0"],
    {
      cwd,
      encoding: "utf8",
      timeout: 30_000,
    }
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /between 1 and 32/);
});

test("init creates a valid JSON starter config", async (t) => {
  const { readFile } = await import("node:fs/promises");
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-init-starter-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const result = spawnSync(process.execPath, [cli, "init"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });

  assert.equal(result.status, 0, result.stderr);
  const source = await readFile(join(cwd, ".unifyrc.json"), "utf8");
  const config = JSON.parse(source);
  assert.ok(Object.keys(config.languages).length > 0);
  assert.deepEqual(config.ignore, [
    "node_modules/**",
    "vendor/**",
    "dist/**",
    "build/**",
  ]);
  assert.match(source, /\\n$/);
});

test("init --autodetect configures only detected languages and frameworks", async (t) => {
  const { writeFile } = await import("node:fs/promises");
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-init-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "artisan"), "");
  await writeFile(join(cwd, "a.php"), "<?php\n");
  await writeFile(join(cwd, "main.go"), "package main\n");
  const result = spawnSync(process.execPath, [cli, "init", "--autodetect"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const { readFile } = await import("node:fs/promises");
  const config = JSON.parse(await readFile(join(cwd, ".unifyrc.json"), "utf8"));
  assert.deepEqual(config.languages, {
    go: { formatter: "gofmt" },
    php: { formatter: "pint" },
  });
  assert.ok(config.ignore.includes("storage/**"));
});

test("init --autodetect covers vue/tsx/astro and hints at missing plugins", async (t) => {
  const { writeFile, readFile } = await import("node:fs/promises");
  const cwd = await mkdtemp(join(tmpdir(), "unify-cli-init-web-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const name of ["a.vue", "b.tsx", "c.jsx", "d.astro"])
    await writeFile(join(cwd, name), "");
  const result = spawnSync(process.execPath, [cli, "init", "--autodetect"], {
    cwd,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(await readFile(join(cwd, ".unifyrc.json"), "utf8"));
  assert.deepEqual(Object.keys(config.languages), [
    "astro",
    "javascript",
    "typescript",
    "vue",
  ]);
  assert.match(result.stderr, /prettier-plugin-astro/);
});
