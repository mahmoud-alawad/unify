import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PintAdapter, PhpcsAdapter } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t, bins) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-php-tools-"));
  await mkdir(join(cwd, "vendor", "bin"), { recursive: true });
  for (const [name, code] of Object.entries(bins)) {
    const path = join(cwd, "vendor", "bin", name);
    await writeFile(
      path,
      `#!/usr/bin/env node\nconst a=process.argv.slice(2);const f=a[a.length-1];\nif(a.includes("--version")){console.log("${name} 1.0");process.exit(0)}\n${code}\n`
    );
    await chmod(path, 0o755);
  }
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

testPosix(
  "pint: availability, blade exclusion, check and format",
  async (t) => {
    const cwd = await fixture(t, {
      pint: 'if(f.endsWith("dirty.php")&&a.includes("--test")){console.log("diff");process.exit(1)}',
    });
    const pint = new PintAdapter();
    assert.equal(await pint.isAvailable(cwd), true);
    assert.equal(await pint.getVersion(cwd), "pint 1.0");
    assert.equal(await pint.supportsFile("a.blade.php"), false);
    const checked = await pint.check(["clean.php", "dirty.php"], { cwd });
    assert.equal(checked.success, false);
    assert.deepEqual(checked.unchangedFiles, ["clean.php"]);
    assert.deepEqual(checked.formattedFiles, ["dirty.php"]);
    assert.equal(checked.diffs?.[0]?.diff, "diff");
    assert.equal((await pint.format(["dirty.php"], { cwd })).success, true);
  }
);

testPosix(
  "phpcs: phpcbf formats (exit 1 = fixed), phpcs reports diff",
  async (t) => {
    const cwd = await fixture(t, {
      phpcbf:
        'if(f.endsWith("dirty.php"))process.exit(1);if(f.endsWith("bad.php"))process.exit(3)',
      phpcs:
        'if(f.endsWith("dirty.php")){console.log("--- diff");process.exit(1)}',
    });
    const phpcs = new PhpcsAdapter();
    assert.equal(await phpcs.isAvailable(cwd), true);
    const formatted = await phpcs.format(["dirty.php", "bad.php"], { cwd });
    assert.deepEqual(formatted.formattedFiles, ["dirty.php"]);
    assert.equal(formatted.errors.length, 1);
    const checked = await phpcs.check(["dirty.php", "ok.php"], { cwd });
    assert.deepEqual(checked.formattedFiles, ["dirty.php"]);
    assert.deepEqual(checked.unchangedFiles, ["ok.php"]);
    assert.equal(checked.diffs?.[0]?.diff, "--- diff");
  }
);

testPosix("reports missing executable", async (t) => {
  const cwd = await fixture(t, {});
  assert.equal(await new PintAdapter().isAvailable(cwd), false);
  assert.match(
    (await new PintAdapter().format(["a.php"], { cwd })).errors[0].message,
    /laravel\/pint/
  );
});

testPosix(
  "falls back to a global binary on PATH when vendor/bin lacks it",
  async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), "unify-php-empty-"));
    const globalDir = await mkdtemp(join(tmpdir(), "unify-php-global-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    t.after(() => rm(globalDir, { recursive: true, force: true }));
    const path = join(globalDir, "pint");
    await writeFile(
      path,
      '#!/usr/bin/env node\nconsole.log("global pint 1.0");\n'
    );
    await chmod(path, 0o755);
    const previous = process.env.PATH;
    t.after(() => {
      process.env.PATH = previous;
    });
    const pint = new PintAdapter();
    process.env.PATH = "/nonexistent";
    assert.equal(await pint.isAvailable(cwd), false);
    process.env.PATH = `${globalDir}:${previous}`;
    assert.equal(await pint.isAvailable(cwd), true);
    assert.equal(await pint.getVersion(cwd), "global pint 1.0");
    assert.equal((await pint.format(["a.php"], { cwd })).success, true);
  }
);
