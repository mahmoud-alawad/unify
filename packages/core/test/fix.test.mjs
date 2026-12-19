import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadConfig,
  resolveFiles,
  runResolved,
  detectConfig,
} from "../dist/index.js";

function adapter(
  name,
  calls,
  { implicit, extensions = [".js"], dirty = false } = {}
) {
  return {
    name,
    languages: ["javascript"],
    extensions,
    implicit,
    isAvailable: async () => true,
    format: async (files) => {
      calls.push(`${name}:write`);
      return {
        success: true,
        formattedFiles: [...files],
        unchangedFiles: [],
        errors: [],
      };
    },
    check: async (files) => {
      calls.push(`${name}:check`);
      return dirty
        ? {
            success: false,
            formattedFiles: [...files],
            unchangedFiles: [],
            errors: [],
          }
        : {
            success: true,
            formattedFiles: [],
            unchangedFiles: [...files],
            errors: [],
          };
    },
  };
}

async function project(t, config, files = { "a.js": "" }) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-fix-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, ".unifyrc.json"), JSON.stringify(config));
  for (const [name, content] of Object.entries(files))
    await writeFile(join(cwd, name), content);
  return cwd;
}

test("config accepts fix arrays and rejects malformed ones", async (t) => {
  const ok = await project(t, {
    languages: { javascript: { formatter: "prettier", fix: ["eslint"] } },
  });
  assert.deepEqual(
    (await loadConfig({ cwd: ok })).config.languages.javascript.fix,
    ["eslint"]
  );
  const bad = await project(t, {
    languages: { javascript: { formatter: "prettier", fix: "eslint" } },
  });
  await assert.rejects(loadConfig({ cwd: bad }), /fix must be an array/);
});

test("fixers run before the formatter in write mode and both run in check mode", async (t) => {
  const calls = [];
  const adapters = [
    adapter("fmt", calls),
    adapter("lint", calls, { implicit: false }),
  ];
  const cwd = await project(t, {
    languages: { javascript: { formatter: "fmt", fix: ["lint"] } },
  });
  const resolved = await resolveFiles(
    [join(cwd, "a.js")],
    adapters,
    (await loadConfig({ cwd })).config,
    cwd
  );
  assert.equal(resolved.fixers.size, 1);
  await runResolved(resolved, { cwd, mode: "write" });
  assert.deepEqual(calls, ["lint:write", "fmt:write"]);
  calls.length = 0;
  const check = await runResolved(resolved, { cwd, mode: "check" });
  assert.deepEqual(calls, ["lint:check", "fmt:check"]);
  assert.equal(check.success, true);
  assert.deepEqual(check.unchangedFiles, [join(cwd, "a.js")]);
});

test("a dirty fixer makes check fail and the file is reported once", async (t) => {
  const calls = [];
  const adapters = [
    adapter("fmt", calls),
    adapter("lint", calls, { implicit: false, dirty: true }),
  ];
  const cwd = await project(t, {
    languages: { javascript: { formatter: "fmt", fix: ["lint"] } },
  });
  const resolved = await resolveFiles(
    [join(cwd, "a.js")],
    adapters,
    (await loadConfig({ cwd })).config,
    cwd
  );
  const check = await runResolved(resolved, { cwd, mode: "check" });
  assert.equal(check.success, false);
  assert.deepEqual(check.formattedFiles, [join(cwd, "a.js")]);
  assert.deepEqual(check.unchangedFiles, []);
});

test("unknown fixer is reported; implicit=false adapters are not auto-selected", async (t) => {
  const calls = [];
  const cwd = await project(t, {
    languages: { javascript: { formatter: "fmt", fix: ["nope"] } },
  });
  const config = (await loadConfig({ cwd })).config;
  const resolved = await resolveFiles(
    [join(cwd, "a.js")],
    [adapter("fmt", calls)],
    config,
    cwd
  );
  assert.match(resolved.issues[0].message, /unknown fixer "nope"/);
  const auto = await resolveFiles(
    [join(cwd, "a.js")],
    [adapter("opt-in", calls, { implicit: false })],
    {},
    cwd
  );
  assert.equal(auto.byAdapter.size, 0);
  assert.equal(auto.issues.length, 0);
});

test("autodetect picks biome, eslint fix, shell and toml", async (t) => {
  const cwd = await project(
    t,
    {},
    {
      "package.json": JSON.stringify({
        devDependencies: { "@biomejs/biome": "1", eslint: "9" },
      }),
      "a.ts": "",
      "run.sh": "",
      "Cargo.toml": "",
    }
  );
  const { config, frameworks } = await detectConfig(cwd);
  assert.deepEqual(frameworks.sort(), ["biome", "eslint"]);
  assert.deepEqual(config.languages.typescript, {
    formatter: "biome",
    fix: ["eslint"],
  });
  assert.deepEqual(config.languages.shell, { formatter: "shfmt" });
  assert.deepEqual(config.languages.toml, { formatter: "taplo" });
});
