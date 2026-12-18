'use strict';
// Guidance requests: a staff member describes a situation and adds screenshots,
// and Claude answers with steps that follow FAD's rules. Kept in
// data/guidance.json, screenshots in data/guidance/<id>/ (deleted after
// RETENTION_DAYS). Visible to the person who asked, and to High Council and up.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');

const FILE = path.join(config.dataDir, 'guidance.json');
let items = [];
try {
  items = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch (err) {
  if (err.code !== 'ENOENT') console.error(`[guidance] Could not read guidance.json: ${err.message}`);
}

let saving = Promise.resolve();
function save() {
  const data = JSON.stringify(items, null, 2);
  saving = saving.then(async () => {
    await fs.promises.writeFile(`${FILE}.tmp`, data);
    await fs.promises.rename(`${FILE}.tmp`, FILE);
  });
  return saving;
}

function newId() {
  for (;;) {
    const id = 'G-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    if (!items.some((g) => g.id === id)) return id;
  }
}

const dir = (id) => path.join(config.dataDir, 'guidance', id);
const byId = (id) => items.find((g) => g.id === String(id).toUpperCase());
const create = (g) => {
  items.unshift(g);
  save();
  return g;
};
const update = (g) => {
  g.updatedAt = new Date().toISOString();
  return save();
};
const visibleTo = (user, canSeeAll) => items.filter((g) => canSeeAll || g.by === user.id);

function purgeOld() {
  if (config.retentionDays <= 0) return;
  const cutoff = Date.now() - config.retentionDays * 86400_000;
  let changed = false;
  for (const g of items) {
    if (g.filesPurged || new Date(g.createdAt).getTime() > cutoff) continue;
    fs.rmSync(dir(g.id), { recursive: true, force: true });
    g.filesPurged = true;
    changed = true;
  }
  if (changed) save();
}

module.exports = { newId, dir, byId, create, update, visibleTo, purgeOld };
