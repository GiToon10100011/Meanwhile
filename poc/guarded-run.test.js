// Tests for guarded-run.js. They only ever call a fake cmux (MEANWHILE_CMUX_BIN),
// so running them never changes the real cmux selection.
// Run: node --test poc/guarded-run.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const WRAPPER = path.join(__dirname, 'guarded-run.js');

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meanwhile-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, 'cmux-calls.log');
  const fake = path.join(dir, 'fake-cmux');
  fs.writeFileSync(
    fake,
    `#!/bin/sh\necho "$@" >> "${log}"\n[ -n "$FAKE_CMUX_SLEEP" ] && exec sleep "$FAKE_CMUX_SLEEP"\nexit "\${FAKE_CMUX_EXIT:-0}"\n`,
    { mode: 0o755 },
  );
  return {
    dir,
    fake,
    marker: path.join(dir, 'child-started'),
    calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []),
  };
}

function run(sb, args, extraEnv = {}, onSpawn) {
  return new Promise((resolve) => {
    const env = { ...process.env, MEANWHILE_CMUX_BIN: sb.fake, MEANWHILE_RETURN_SURFACE: 'surface:1', ...extraEnv };
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    const started = Date.now();
    const p = spawn(process.execPath, [WRAPPER, ...args], { env });
    let stderr = '';
    p.stderr.on('data', (d) => (stderr += d));
    p.stdout.on('data', () => {});
    if (onSpawn) onSpawn(p);
    p.on('close', (code, signal) => resolve({ code, signal, stderr, ms: Date.now() - started }));
  });
}

const node = (code, ...rest) => ['--', process.execPath, '-e', code, ...rest];

async function waitFor(file) {
  for (let i = 0; i < 150; i++) {
    if (fs.existsSync(file)) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`child never started: ${file}`);
}

test('normal exit: returns once to the surface and keeps exit code 0', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, node('process.exit(0)'));
  assert.equal(r.code, 0);
  assert.deepEqual(sb.calls(), ['focus-panel --panel surface:1']);
});

test('workspace is passed to cmux when set', async (t) => {
  const sb = sandbox(t);
  await run(sb, node('process.exit(0)'), { MEANWHILE_RETURN_WORKSPACE: 'workspace:7' });
  assert.deepEqual(sb.calls(), ['focus-panel --panel surface:1 --workspace workspace:7']);
});

test('program crash: exit code is kept and it still returns', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, node('process.exit(3)'));
  assert.equal(r.code, 3);
  assert.equal(sb.calls().length, 1);
});

test('program killed with SIGKILL: still returns, exit code 137', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, node("process.kill(process.pid, 'SIGKILL')"));
  assert.equal(r.code, 137);
  assert.equal(sb.calls().length, 1);
});

test('SIGTERM to the wrapper is forwarded to the program, then it returns', async (t) => {
  const sb = sandbox(t);
  const r = await run(
    sb,
    node("require('fs').writeFileSync(process.argv[1], 'up'); setInterval(() => {}, 1000)", sb.marker),
    {},
    async (p) => {
      await waitFor(sb.marker);
      p.kill('SIGTERM');
    },
  );
  assert.equal(r.code, 143);
  assert.equal(sb.calls().length, 1);
});

test('program that cannot start: exit 127 and still returns', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, ['--', '/nonexistent/meanwhile-program']);
  assert.equal(r.code, 127);
  assert.match(r.stderr, /could not start/);
  assert.equal(sb.calls().length, 1);
});

test('no return target: refuses, never runs the program, never calls cmux', async (t) => {
  const sb = sandbox(t);
  const r = await run(
    sb,
    node("require('fs').writeFileSync(process.argv[1], 'up')", sb.marker),
    { MEANWHILE_RETURN_SURFACE: undefined },
  );
  assert.equal(r.code, 2);
  assert.match(r.stderr, /no way back/);
  assert.equal(fs.existsSync(sb.marker), false);
  assert.equal(sb.calls().length, 0);
});

test('no command: usage error, exit 2', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, []);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /usage/);
  assert.equal(sb.calls().length, 0);
});

test('cmux failing is reported loudly and does not change the exit code', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, node('process.exit(0)'), { FAKE_CMUX_EXIT: '1' });
  assert.equal(r.code, 0);
  assert.match(r.stderr, /could not return to the session \(exit 1\)/);
});

test('cmux hanging is cut off by the timeout', async (t) => {
  const sb = sandbox(t);
  const r = await run(sb, node('process.exit(0)'), { FAKE_CMUX_SLEEP: '5', MEANWHILE_BACK_TIMEOUT_MS: '300' });
  assert.equal(r.code, 0);
  assert.match(r.stderr, /could not return to the session/);
  assert.ok(r.ms < 3000, `took ${r.ms}ms`);
});
