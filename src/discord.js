'use strict';
// Talks to Discord's HTTP API. Uses no gateway connection, so it runs next to the
// existing ticket bot without getting in its way. Everything with the bot token is
// optional: without it the site still works, it just can't DM people or give roles.

const fs = require('node:fs');
const config = require('./config');

const API = 'https://discord.com/api/v10';

class DiscordError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(path, { method = 'GET', token, bot = false, body, form } = {}) {
  const headers = { 'User-Agent': 'FAD-Fillin (https://github.com/HuzzySnuzzy/FAD_Fillin, 1.0)' };
  if (bot) headers.Authorization = `Bot ${config.discord.botToken}`;
  else if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(path.startsWith('http') ? path : API + path, { method, headers, body: payload });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, Math.min(10, data.retry_after || 1) * 1000));
      continue;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) throw new DiscordError(res.status, `Discord ${method} ${path.replace(/\/webhooks\/.*/, '/webhooks/…')} -> ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  throw new DiscordError(429, 'Discord rate limit');
}

async function exchangeCode(code, redirectUri) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.discord.clientId,
      client_secret: config.discord.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!res.ok) throw new DiscordError(res.status, `OAuth token exchange failed: ${res.status}`);
  return res.json();
}

const currentUser = (token) => call('/users/@me', { token });

// The user's member object in the FAD server (roles, nickname), or null if not a member.
async function memberWithUserToken(token) {
  if (!config.discord.guildId) return null;
  try {
    return await call(`/users/@me/guilds/${config.discord.guildId}/member`, { token });
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

function avatarUrl(user, size = 64) {
  if (user && user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=${size}`;
  const index = user ? Number((BigInt(user.id) >> 22n) % 6n) : 0;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

// ---- Webhook posts to the staff / leadership channel ----

const COLORS = { pending: 0xf6c90e, needs_info: 0x2ee6e6, approved: 0x3ad06b, denied: 0xe23d5b, closed: 0x777777 };
const STATUS_TEXT = { pending: 'Waiting for staff', needs_info: 'Waiting for member', approved: 'Approved', denied: 'Denied', closed: 'Closed' };

function webhookFor(form) {
  return form.leadership ? config.discord.leadershipWebhook || '' : config.discord.staffWebhook;
}

const REC_TEXT = {
  looks_complete: '✅ looks complete',
  ask_for_info: '❓ something is missing',
  needs_staff_judgment: '🤔 needs staff judgment',
  likely_deny: '⛔ likely deny',
};

function embedFor(sub, form, link) {
  const fields = [];
  for (const field of form.sensitive ? [] : form.fields) {
    if (field.type === 'file') {
      const n = sub.files.filter((f) => f.field === field.name).length;
      if (n) fields.push({ name: field.label.slice(0, 256), value: `${n} picture${n === 1 ? '' : 's'} (see below / on the site)`, inline: false });
      continue;
    }
    const v = sub.fields[field.name];
    if (v === undefined || v === '' || v === null) continue;
    const text = typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
    fields.push({ name: field.label.slice(0, 256), value: text.slice(0, 1024), inline: text.length < 40 && field.type !== 'textarea' });
  }
  return {
    title: `${form.title} · ${sub.ref}`.slice(0, 256),
    url: link,
    color: COLORS[sub.status] ?? COLORS.pending,
    author: { name: `${sub.name} (@${sub.username})`, icon_url: avatarUrl({ id: sub.userId, avatar: sub.avatar }) },
    description: `<@${sub.userId}> · ID \`${sub.userId}\`\n**Status:** ${STATUS_TEXT[sub.status]}${sub.lastAction ? ` · ${sub.lastAction}` : ''}${
      sub.claimedByName ? `\n**Claimed by:** ${sub.claimedByName}` : ''
    }${form.sensitive ? '\n🔒 Private ticket: answers and pictures are only on the website.' : ''}\n[Open the ticket](${link})`,
    fields: [...aiFields(sub), ...fields].slice(0, 25),
    timestamp: sub.createdAt,
  };
}

function aiFields(sub) {
  const r = sub.ai && sub.ai.result;
  if (!r) return [];
  const extra = r.missing.length ? `\nMissing: ${r.missing.join('; ')}` : '';
  return [{ name: `🤖 Claude: ${REC_TEXT[r.recommendation]} · ${r.priority} priority`, value: `${r.summary}${extra}`.slice(0, 1024) || '-', inline: false }];
}

// Posts a new submission, with its pictures attached when they fit in one message.
async function postSubmission(sub, form, link, absoluteFilePath) {
  const url = webhookFor(form);
  if (!url) return null;
  const embed = embedFor(sub, form, link);
  const form_ = new FormData();
  const attachments = [];
  let total = 0;
  for (const f of form.sensitive ? [] : sub.files.slice(0, 10)) {
    total += f.size;
    if (total > 9 * 1024 * 1024) break;
    const buf = await fs.promises.readFile(absoluteFilePath(f));
    const i = attachments.length;
    attachments.push({ id: i, filename: f.stored, description: `${f.field}` });
    form_.append(`files[${i}]`, new Blob([buf], { type: f.type }), f.stored);
  }
  if (attachments.length) embed.image = { url: `attachment://${attachments[0].filename}` };
  form_.append(
    'payload_json',
    JSON.stringify({
      username: 'FAD Forms',
      embeds: [embed],
      attachments,
      allowed_mentions: { parse: [] },
    }),
  );
  const msg = await call(`${url}?wait=true`, { method: 'POST', form: form_ });
  return msg && msg.id;
}

// Updates the colour and status line of the original webhook message.
async function updateSubmissionMessage(sub, form, link) {
  const url = webhookFor(form);
  if (!url || !sub.webhookMessageId) return;
  const embed = embedFor(sub, form, link);
  if (sub.files.length && !sub.filesPurged && !form.sensitive) embed.image = { url: `attachment://${sub.files[0].stored}` };
  await call(`${url}/messages/${sub.webhookMessageId}`, { method: 'PATCH', body: { embeds: [embed], allowed_mentions: { parse: [] } } });
}

async function postNote(form, content) {
  const url = webhookFor(form);
  if (!url) return;
  await call(url, { method: 'POST', body: { username: 'FAD Forms', content: content.slice(0, 2000), allowed_mentions: { parse: [] } } });
}

// ---- Optional bot-token actions ----

const botEnabled = () => Boolean(config.discord.botToken);

async function dmUser(userId, content) {
  if (!botEnabled() || !config.discord.dmOnUpdate) return false;
  const channel = await call('/users/@me/channels', { method: 'POST', bot: true, body: { recipient_id: userId } });
  await call(`/channels/${channel.id}/messages`, { method: 'POST', bot: true, body: { content: content.slice(0, 2000), allowed_mentions: { parse: [] } } });
  return true;
}

async function addRole(userId, roleId, reason) {
  if (!botEnabled() || !config.discord.guildId || !roleId) return false;
  await fetch(`${API}/guilds/${config.discord.guildId}/members/${userId}/roles/${roleId}`, {
    method: 'PUT',
    headers: { Authorization: `Bot ${config.discord.botToken}`, 'X-Audit-Log-Reason': encodeURIComponent(reason).slice(0, 500) },
  }).then((res) => {
    if (!res.ok) throw new DiscordError(res.status, `Could not add role: ${res.status}`);
  });
  return true;
}

async function removeRole(userId, roleId, reason) {
  if (!botEnabled() || !config.discord.guildId || !roleId) return false;
  const res = await fetch(`${API}/guilds/${config.discord.guildId}/members/${userId}/roles/${roleId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bot ${config.discord.botToken}`, 'X-Audit-Log-Reason': encodeURIComponent(reason).slice(0, 500) },
  });
  if (!res.ok && res.status !== 404) throw new DiscordError(res.status, `Could not remove role: ${res.status}`);
  return true;
}

const getUser = (id) => (botEnabled() ? call(`/users/${id}`, { bot: true }) : null);

module.exports = {
  removeRole,
  getUser,
  DiscordError,
  exchangeCode,
  currentUser,
  memberWithUserToken,
  avatarUrl,
  postSubmission,
  updateSubmissionMessage,
  postNote,
  dmUser,
  addRole,
  botEnabled,
  STATUS_TEXT,
};
