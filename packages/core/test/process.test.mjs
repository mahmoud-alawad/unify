import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "../dist/index.js";

const testPosix = process.platform === "win32" ? test.skip : test;

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "unify-process-"));
  const bin = join(cwd, "bin");
  await mkdir(bin, { recursive: true });
  const executable = join(bin, "fake-formatter");
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, executable };
}

testPosix(
  "captures stdout and stderr and preserves argument boundaries",
  async (t) => {
    const f = await fixture(t);
    await writeFile(
      f.executable,
      "#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify(process.argv.slice(2)));\nprocess.stderr.write('diagnostic');\n"
    );
    await chmod(f.executable, 0o755);
    const result = await runProcess(f.executable, ["semi;colon", "two words"], {
      cwd: f.cwd,
    });
    assert.equal(result.code, 0);
    assert.equal(result.stdout, '["semi;colon","two words"]');
    assert.equal(result.stderr, "diagnostic");
    assert.equal(result.timedOut, false);
    assert.equal(result.aborted, false);
  }
);

testPosix("terminates a process when its timeout expires", async (t) => {
  const f = await fixture(t);
  await writeFile(
    f.executable,
    "#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n"
  );
  await chmod(f.executable, 0o755);
  const result = await runProcess(f.executable, [], {
    cwd: f.cwd,
    timeoutMs: 40,
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.aborted, false);
  assert.notEqual(result.code, 0);
});

testPosix(
  "terminates a process when its AbortSignal is triggered",
  async (t) => {
    const f = await fixture(t);
    await writeFile(
      f.executable,
      "#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n"
    );
    await chmod(f.executable, 0o755);
    const controller = new AbortController();
    const pending = runProcess(f.executable, [], {
      cwd: f.cwd,
      signal: controller.signal,
      timeoutMs: 2_000,
    });
    setTimeout(() => controller.abort(), 40);
    const result = await pending;
    assert.equal(result.aborted, true);
    assert.equal(result.timedOut, false);
    assert.notEqual(result.code, 0);
  }
);

test("does not start a process when the signal is already aborted", async (t) => {
  const f = await fixture(t);
  const controller = new AbortController();
  controller.abort();
  const result = await runProcess(f.executable, [], {
    cwd: f.cwd,
    signal: controller.signal,
  });
  assert.equal(result.aborted, true);
  assert.equal(result.code, null);
});
