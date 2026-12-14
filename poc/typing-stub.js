#!/usr/bin/env node
// Phase 0 stand-in for the typing practice screen. Not the real feature.
// Uses its own alternate screen, echoes keystrokes, and on ESC / Ctrl-Q leaves the
// alternate screen and asks cmux to select the session surface again.
const fs = require('fs');
const { spawnSync } = require('child_process');

const logDir = process.env.POC_LOG_DIR || '.';
const keyLog = `${logDir}/typing-keys.log`;
const out = (s) => process.stdout.write(s);

fs.writeFileSync(`${logDir}/typing-stub.pid`, String(process.pid));

function leave() {
  out('\x1b[?1049l');
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
}

function back() {
  const target = process.env.MEANWHILE_RETURN_SURFACE;
  if (!target) return;
  const args = ['focus-panel', '--panel', target];
  if (process.env.MEANWHILE_RETURN_WORKSPACE) {
    args.push('--workspace', process.env.MEANWHILE_RETURN_WORKSPACE);
  }
  spawnSync('cmux', args, { stdio: 'inherit' });
}

function quit() {
  leave();
  back();
  process.exit(0);
}

process.on('SIGTERM', quit);

out('\x1b[?1049h\x1b[2J\x1b[H');
out('MEANWHILE typing stub (PoC)\r\nESC or Ctrl-Q: back to the session\r\n\r\n> ');

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.on('data', (buf) => {
  fs.appendFileSync(keyLog, `${Date.now()} ${buf.toString('hex')}\n`);
  if (buf.length === 1 && (buf[0] === 0x1b || buf[0] === 0x11)) quit();
  out(buf.toString().replace(/\r/g, '\r\n'));
});
