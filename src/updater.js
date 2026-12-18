'use strict';
// While running under scripts/start.sh, checks git for a new version every
// UPDATE_CHECK_MINUTES. When there is one, the site exits with code 75 and
// start.sh runs scripts/update.sh (which rolls back if the new version fails).

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const config = require('./config');

const RESTART_CODE = 75;
const FAILED_MARKER = path.join(config.root, '.fad-update-failed');

function git(args) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-c', `safe.directory=${config.root}`, ...args], { cwd: config.root, timeout: 120_000 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout.trim()),
    );
  });
}

let current = 'dev';
try {
  const head = fs.readFileSync(path.join(config.root, '.git', 'HEAD'), 'utf8').trim();
  const ref = head.startsWith('ref: ') ? fs.readFileSync(path.join(config.root, '.git', head.slice(5)), 'utf8').trim() : head;
  current = ref.slice(0, 7);
} catch {
  // not a git checkout (local copy): stays "dev"
}

const version = () => current;

function start(restart) {
  if (!config.update.enabled || !fs.existsSync(path.join(config.root, '.git'))) return;
  if (!/^[A-Za-z0-9._/-]+$/.test(config.update.branch)) return;
  const check = async () => {
    try {
      await git(['fetch', '--quiet', '--depth', '1', 'origin', config.update.branch]);
      const [head, latest] = await Promise.all([git(['rev-parse', 'HEAD']), git(['rev-parse', 'FETCH_HEAD'])]);
      if (head === latest) return;
      if (fs.existsSync(FAILED_MARKER) && fs.readFileSync(FAILED_MARKER, 'utf8').trim() === latest) return;
      console.log(`[update] New version ${latest.slice(0, 7)} found, restarting to install it…`);
      restart();
    } catch (err) {
      console.warn(`[update] Could not check for updates: ${err.message.split('\n')[0]}`);
    }
  };
  setInterval(check, config.update.minutes * 60_000).unref();
  console.log(`[update] Checking for updates every ${config.update.minutes} min on ${config.update.branch}.`);
}

module.exports = { start, version, RESTART_CODE };
