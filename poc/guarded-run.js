#!/usr/bin/env node
// Follow-up to Phase 0. Runs a typing program and ALWAYS asks cmux to select the
// session surface again afterwards, even if the program crashes or is killed.
// Not the real feature: it only guards the way back to the session.
//
// Usage: node guarded-run.js -- <command> [args...]
// Env:   MEANWHILE_RETURN_SURFACE    required, e.g. surface:12
//        MEANWHILE_RETURN_WORKSPACE  optional, e.g. workspace:3
//        MEANWHILE_CMUX_BIN          optional, defaults to "cmux" (tests point it at a fake)
//        MEANWHILE_BACK_TIMEOUT_MS   optional, defaults to 5000
//
// Cannot help if this wrapper itself is killed with SIGKILL.
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const env = process.env;
const target = env.MEANWHILE_RETURN_SURFACE;
const sep = process.argv.indexOf('--');
const cmd = sep === -1 ? [] : process.argv.slice(sep + 1);

function die(message) {
  process.stderr.write(`meanwhile: ${message}\n`);
  process.exit(2);
}

if (cmd.length === 0) die('usage: guarded-run.js -- <command> [args...]');
// Without a way back, do not run anything that takes over the screen.
if (!target) die('refusing to run: MEANWHILE_RETURN_SURFACE is not set, so there is no way back to the session');

function returnToSession() {
  const args = ['focus-panel', '--panel', target];
  if (env.MEANWHILE_RETURN_WORKSPACE) args.push('--workspace', env.MEANWHILE_RETURN_WORKSPACE);
  const timeout = Number(env.MEANWHILE_BACK_TIMEOUT_MS) || 5000;
  const r = spawnSync(env.MEANWHILE_CMUX_BIN || 'cmux', args, {
    stdio: 'inherit',
    timeout,
    env: { ...env, CMUX_QUIET: '1' },
  });
  if (r.error || r.status !== 0) {
    const why = r.error ? r.error.message : `exit ${r.status}`;
    process.stderr.write(`meanwhile: could not return to the session (${why})\n`);
    return false;
  }
  return true;
}

const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit' });
let finished = false;

function finish(code) {
  if (finished) return;
  finished = true;
  returnToSession();
  process.exit(code);
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => child.kill(sig));
}
child.on('error', (e) => {
  process.stderr.write(`meanwhile: could not start ${cmd[0]}: ${e.message}\n`);
  finish(127);
});
child.on('exit', (code, signal) => {
  finish(code !== null ? code : 128 + (os.constants.signals[signal] || 0));
});
