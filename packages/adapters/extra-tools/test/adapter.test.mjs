import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  BiomeAdapter,
  EslintAdapter,
  ShfmtAdapter,
  TaploAdapter,
} from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

/** Install fake executables on PATH; each script body sees `args`, `file`. */
async function fixture(t, bins) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-extra-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  for (const [name, body] of Object.entries(bins)) {
    const path = join(bin, name);
    await writeFile(
      path,
      `#!/usr/bin/env node\nconst args=process.argv.slice(2);const file=args[args.length-1]||"";\nif(args[0]==="--version"){console.log("${name} 1.2.3");process.exit(0)}\n${body}\n`
    );
    await chmod(path, 0o755);
  }
  const oldPath = process.env.PATH;
  process.env.PATH = bin + delimiter + oldPath;
  t.after(async () => {
    process.env.PATH = oldPath;
    await rm(cwd, { recursive: true, force: true });
  });
  return cwd;
}

test("all extra tools are opt-in (never auto-selected)", () => {
  for (const adapter of [
    new BiomeAdapter(),
    new ShfmtAdapter(),
    new TaploAdapter(),
    new EslintAdapter(),
  ])
    assert.equal(adapter.implicit, false, adapter.name);
});

testPosix("biome: availability, check diff and format", async (t) => {
  const cwd = await fixture(t, {
    biome:
      'if(file.endsWith("dirty.ts")&&!args.includes("--write")){console.log("diff");process.exit(1)}if(file.endsWith("bad.ts")){console.error("syntax");process.exit(2)}',
  });
  const biome = new BiomeAdapter();
  assert.equal(await biome.isAvailable(cwd), true);
  assert.equal(await biome.getVersion(cwd), "biome 1.2.3");
  assert.equal(await biome.supportsFile("a.tsx"), true);
  assert.equal(await biome.supportsFile("a.py"), false);
  const checked = await biome.check(["clean.ts", "dirty.ts"], { cwd });
  assert.deepEqual(checked.unchangedFiles, ["clean.ts"]);
  assert.deepEqual(checked.formattedFiles, ["dirty.ts"]);
  assert.equal(checked.diffs?.[0]?.diff, "diff");
  assert.equal((await biome.format(["dirty.ts"], { cwd })).success, true);
  const broken = await biome.format(["bad.ts"], { cwd });
  assert.equal(broken.success, false);
  assert.match(broken.errors[0].message, /syntax/);
});

testPosix("shfmt and taplo: exit 1 in check means dirty", async (t) => {
  const cwd = await fixture(t, {
    shfmt:
      'if(args[0]==="-d"&&file.endsWith("dirty.sh")){console.log("d");process.exit(1)}',
    taplo:
      'if(args.includes("--check")&&file.endsWith("dirty.toml")){process.exit(1)}',
  });
  const shfmt = new ShfmtAdapter();
  const checked = await shfmt.check(["a.sh", "dirty.sh"], { cwd });
  assert.deepEqual(checked.formattedFiles, ["dirty.sh"]);
  assert.equal((await shfmt.format(["dirty.sh"], { cwd })).success, true);
  const taplo = new TaploAdapter();
  const toml = await taplo.check(["a.toml", "dirty.toml"], { cwd });
  assert.deepEqual(toml.unchangedFiles, ["a.toml"]);
  assert.deepEqual(toml.formattedFiles, ["dirty.toml"]);
});

testPosix(
  "eslint: unfixable problems are not errors; crashes are; check reads fix output",
  async (t) => {
    const cwd = await fixture(t, {
      eslint: `
if(file.endsWith("crash.js")){console.error("config error");process.exit(2)}
if(args.includes("--fix-dry-run")){
  const fixable=file.endsWith("fixable.js");
  console.log(JSON.stringify([fixable?{output:"x"}:{}]));
  process.exit(file.endsWith("lint.js")?1:0)
}
if(file.endsWith("lint.js"))process.exit(1)`,
    });
    const eslint = new EslintAdapter();
    assert.equal((await eslint.format(["lint.js"], { cwd })).success, true);
    const crashed = await eslint.format(["crash.js"], { cwd });
    assert.equal(crashed.success, false);
    assert.match(crashed.errors[0].message, /config error/);
    const checked = await eslint.check(["fixable.js", "lint.js", "ok.js"], {
      cwd,
    });
    assert.deepEqual(checked.formattedFiles, ["fixable.js"]);
    assert.deepEqual(checked.unchangedFiles, ["lint.js", "ok.js"]);
  }
);
