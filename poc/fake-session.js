#!/usr/bin/env node
// Phase 0 stand-in for a long-running Claude Code session.
// Prints inline output on the primary screen and appends a tick every second,
// so a test can tell whether the process kept running while its surface was hidden.
const fs = require('fs');

const logDir = process.env.POC_LOG_DIR || '.';
fs.writeFileSync(`${logDir}/fake-session.pid`, String(process.pid));

for (let i = 1; i <= 30; i++) {
  console.log(`history line ${String(i).padStart(2, '0')}`);
}

let n = 0;
setInterval(() => {
  n += 1;
  const line = `tick ${String(n).padStart(4, '0')} ${new Date().toISOString()}`;
  console.log(line);
  fs.appendFileSync(`${logDir}/ticks.log`, `${line}\n`);
}, 1000);
