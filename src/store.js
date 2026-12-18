'use strict';
// Submissions are kept in data/submissions.json (written atomically) and their
// uploads in data/uploads/<ref>/. A community server sends a handful a day, so a
// JSON file is plenty and needs no database.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');

const FILE = path.join(config.dataDir, 'submissions.json');
let submissions = [];

function load() {
  if (!fs.existsSync(FILE)) return;
  try {
    submissions = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    const broken = `${FILE}.broken-${Date.now()}`;
    fs.copyFileSync(FILE, broken);
    console.error(`[store] submissions.json could not be read (${err.message}); saved a copy as ${broken}.`);
    submissions = [];
  }
}

let saving = Promise.resolve();
function save() {
  const data = JSON.stringify(submissions, null, 2);
  saving = saving.then(async () => {
    const tmp = `${FILE}.tmp`;
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, FILE);
  });
  return saving;
}

// Short, readable reference staff can search for, e.g. FAD-7KQ2XM.
function newRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const bytes = crypto.randomBytes(6);
    const ref = 'FAD-' + [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
    if (!submissions.some((s) => s.ref === ref)) return ref;
  }
}

function create(sub) {
  submissions.push(sub);
  save();
  return sub;
}

const byRef = (ref) => submissions.find((s) => s.ref === String(ref).toUpperCase());
const forUser = (userId) =>
  submissions.filter((s) => s.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const all = () => [...submissions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

function update(sub) {
  sub.updatedAt = new Date().toISOString();
  return save();
}

function uploadDir(ref) {
  return path.join(config.uploadDir, ref);
}

// Deletes uploaded files of finished submissions after RETENTION_DAYS. The text of
// the submission is kept so staff can still see what was decided.
function purgeOldUploads() {
  if (config.retentionDays <= 0) return;
  const cutoff = Date.now() - config.retentionDays * 86400_000;
  let changed = false;
  for (const s of submissions) {
    if (['pending', 'needs_info'].includes(s.status) || s.filesPurged) continue;
    if (new Date(s.updatedAt || s.createdAt).getTime() > cutoff) continue;
    fs.rmSync(uploadDir(s.ref), { recursive: true, force: true });
    s.filesPurged = true;
    changed = true;
  }
  if (changed) save();
}

load();

module.exports = { create, byRef, forUser, all, update, newRef, uploadDir, purgeOldUploads, flush: () => saving };
