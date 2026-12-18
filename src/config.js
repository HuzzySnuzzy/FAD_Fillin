'use strict';
// Reads settings from environment variables (Pterodactyl startup variables) and,
// for local runs, from a .env file in the project root. Real env vars win.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadDotEnv();

const env = (name, fallback = '') => {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v.trim();
};
const bool = (name, fallback) => {
  const v = env(name, '').toLowerCase();
  if (!v) return fallback;
  return ['true', '1', 'yes', 'on'].includes(v);
};
const int = (name, fallback) => {
  const n = Number.parseInt(env(name, ''), 10);
  return Number.isFinite(n) ? n : fallback;
};
const list = (name) =>
  env(name, '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

const DATA_DIR = path.resolve(ROOT, env('DATA_DIR', 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

// The secret signs login cookies. Generated once and kept in data/ if not given.
function appSecret() {
  const given = env('APP_SECRET');
  if (given) return given;
  const file = path.join(DATA_DIR, '.app-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const config = {
  root: ROOT,
  dataDir: DATA_DIR,
  uploadDir: path.join(DATA_DIR, 'uploads'),
  port: int('PORT', int('SERVER_PORT', 8080)),
  publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
  secret: appSecret(),
  cookieSecure: bool('COOKIE_SECURE', false),
  trustProxy: bool('TRUST_PROXY', false),

  discord: {
    clientId: env('DISCORD_CLIENT_ID'),
    clientSecret: env('DISCORD_CLIENT_SECRET'),
    guildId: env('DISCORD_GUILD_ID'),
    inviteUrl: env('DISCORD_INVITE_URL', 'https://discord.gg/furriesafterdark'),
    botToken: env('DISCORD_BOT_TOKEN'),
    // Optional: Discord roles that follow the ranks given on the website.
    rankRoleIds: {
      high_council: env('HIGH_COUNCIL_ROLE_ID'),
      admin: env('ADMIN_ROLE_ID'),
      moderator: env('MODERATOR_ROLE_ID'),
      trainee: env('TRAINEE_ROLE_ID'),
    },
    staffWebhook: env('STAFF_WEBHOOK_URL'),
    leadershipWebhook: env('LEADERSHIP_WEBHOOK_URL'),
    artistRoleId: env('ARTIST_ROLE_ID'),
    ageRoleId: env('AGE_ROLE_ID'),
    dmOnUpdate: bool('DM_ON_UPDATE', true),
  },

  ai: {
    apiKey: env('ANTHROPIC_API_KEY'),
    enabled: Boolean(env('ANTHROPIC_API_KEY')) && bool('AI_ENABLED', true),
    model: env('CLAUDE_MODEL', 'claude-opus-5-5'),
    fallbacks: bool('AI_FALLBACKS', true),
    autoAskMissing: bool('AI_AUTO_ASK_MISSING', false),
    autoAnswer: bool('AI_AUTO_ANSWER', false),
    chat: bool('AI_CHAT', false),
    leadership: bool('AI_LEADERSHIP', false),
  },

  // Discord user IDs that can give and change staff ranks on the website.
  systemAdminIds: list('SYSTEM_ADMIN_IDS').length ? list('SYSTEM_ADMIN_IDS') : ['309330473857974275'],

  maxUploadMb: int('MAX_UPLOAD_MB', 8),
  retentionDays: int('RETENTION_DAYS', 30),

  update: {
    enabled: bool('AUTO_UPDATE', true) && bool('FAD_SUPERVISED', false),
    minutes: Math.max(1, int('UPDATE_CHECK_MINUTES', 30)),
    branch: env('GIT_BRANCH', 'main'),
  },
};

config.loginEnabled = Boolean(config.discord.clientId && config.discord.clientSecret);

module.exports = config;
