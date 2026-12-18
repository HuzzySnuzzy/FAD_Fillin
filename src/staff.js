'use strict';
// Staff ranks, managed on the website by the system admin(s).
//
//   system admin   SYSTEM_ADMIN_IDS. Everything, plus giving and changing ranks.
//   high council   Everything staff can do, plus leadership tickets.
//   admin          All tickets except leadership: reply, approve, deny, close.
//   moderator      Same as admin.
//   trainee        Can read, claim, reply and leave notes, but not approve, deny or
//                  close, and can't open age verification tickets (ID pictures).
//
// Ranks are kept in data/staff.json and take effect on the next page load. With a
// bot token and the *_ROLE_ID settings, the matching Discord role is given or
// removed too.

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const RANKS = [
  { id: 'high_council', label: 'High Council', level: 4 },
  { id: 'admin', label: 'Admin', level: 3 },
  { id: 'moderator', label: 'Moderator', level: 2 },
  { id: 'trainee', label: 'Trainee', level: 1 },
];
const rankById = (id) => RANKS.find((r) => r.id === id);

const STAFF_FILE = path.join(config.dataDir, 'staff.json');
const USERS_FILE = path.join(config.dataDir, 'users.json');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`[staff] Could not read ${path.basename(file)}: ${err.message}`);
    return fallback;
  }
}
function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const state = readJson(STAFF_FILE, { members: {}, log: [] });
// Everyone who has logged in, so the admin page can show names and avatars.
const users = readJson(USERS_FILE, {});

const isSystemAdmin = (id) => config.systemAdminIds.includes(String(id));

function rankOf(id) {
  if (isSystemAdmin(id)) return 'system_admin';
  const m = state.members[id];
  return m && rankById(m.rank) ? m.rank : null;
}

// What a rank may do. `form` is a ticket type from forms.js.
function can(user, perm, form) {
  const rank = user && rankOf(user.id);
  if (!rank) return false;
  const level = rank === 'system_admin' ? 5 : rankById(rank).level;
  switch (perm) {
    case 'staff':
      return true;
    case 'view':
      if (form && form.leadership) return level >= 4;
      if (form && form.sensitive) return level >= 2;
      return true;
    case 'decide': // approve, deny, close, reopen
      return level >= 2 && can(user, 'view', form);
    case 'leadership':
      return level >= 4;
    case 'manageStaff':
      return rank === 'system_admin';
    default:
      return false;
  }
}

function rankLabel(rank) {
  if (rank === 'system_admin') return 'System admin';
  return rankById(rank)?.label || '';
}

function rememberUser(u) {
  users[u.id] = { id: u.id, username: u.username, name: u.name, avatar: u.avatar, lastSeen: new Date().toISOString() };
  try {
    writeJson(USERS_FILE, users);
  } catch (err) {
    console.warn(`[staff] Could not save users.json: ${err.message}`);
  }
}

const knownUser = (id) => users[id] || null;

function list() {
  const rows = Object.entries(state.members)
    .filter(([, m]) => rankById(m.rank))
    .map(([id, m]) => ({ id, ...m, user: knownUser(id) }));
  for (const id of config.systemAdminIds) rows.push({ id, rank: 'system_admin', user: knownUser(id), fixed: true });
  const order = (r) => (r.rank === 'system_admin' ? 9 : rankById(r.rank).level);
  return rows.sort((a, b) => order(b) - order(a) || (a.user?.name || a.id).localeCompare(b.user?.name || b.id));
}

// Sets or removes (rank = null) someone's rank. Returns the previous rank.
function setRank(id, rank, by) {
  if (!/^\d{17,20}$/.test(id)) throw new Error('That is not a Discord user ID (17 to 20 digits).');
  if (isSystemAdmin(id)) throw new Error('System admins are set in the server settings (SYSTEM_ADMIN_IDS), not here.');
  if (rank !== null && !rankById(rank)) throw new Error('Unknown rank.');
  const before = state.members[id]?.rank || null;
  if (rank === null) delete state.members[id];
  else state.members[id] = { rank, by: by.id, byName: by.name, at: new Date().toISOString() };
  state.log.unshift({ at: new Date().toISOString(), id, name: knownUser(id)?.name || null, from: before, to: rank, by: by.id, byName: by.name });
  state.log = state.log.slice(0, 200);
  writeJson(STAFF_FILE, state);
  return before;
}

const log = () => state.log;

// Discord role for each rank (optional).
const discordRoleFor = (rank) => (rank && config.discord.rankRoleIds[rank]) || '';

module.exports = { RANKS, rankById, rankOf, rankLabel, can, isSystemAdmin, list, setRank, log, rememberUser, knownUser, discordRoleFor };
