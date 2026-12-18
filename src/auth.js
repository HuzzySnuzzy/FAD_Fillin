'use strict';
// "Log in with Discord" (OAuth2) and signed session cookies. No passwords are
// stored: the site only keeps the Discord user id, name, avatar and whether the
// person is staff or leadership (read from their roles in the FAD server).

const crypto = require('node:crypto');
const config = require('./config');
const discord = require('./discord');
const staff = require('./staff');

const COOKIE = 'fad_session';
const STATE_COOKIE = 'fad_oauth';
const SESSION_DAYS = 7;
// Server membership is re-read from Discord this often.
const ROLE_REFRESH_MS = 15 * 60 * 1000;

// Sessions are encrypted (AES-256-GCM), not just signed, because they carry the
// user's Discord access token.
const KEY = crypto.createHash('sha256').update(`fad-session:${config.secret}`).digest();

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(obj)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function unseal(value) {
  if (!value) return null;
  try {
    const buf = Buffer.from(value, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString());
  } catch {
    return null;
  }
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (config.cookieSecure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function baseUrl(req) {
  return config.publicUrl || `${req.protocol}://${req.get('host')}`;
}

// Middleware: puts the logged-in user (or null) on req.user and res.locals.user.
async function sessionMiddleware(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.cookies = cookies;
  let session = unseal(cookies[COOKIE]);
  if (session && session.exp < Date.now()) session = null;

  if (session && session.checked + ROLE_REFRESH_MS < Date.now() && session.token) {
    try {
      const member = await discord.memberWithUserToken(session.token);
      session.member = Boolean(member);
    } catch (err) {
      if (err.status === 401) session = null; // token revoked or expired: log in again
      else console.warn(`[auth] Could not refresh roles: ${err.message}`);
    }
    if (session) {
      session.checked = Date.now();
      setCookie(res, COOKIE, seal(session), Math.floor((session.exp - Date.now()) / 1000));
    }
  }

  // Ranks are read fresh on every request, so a rank change takes effect at once.
  if (session) {
    session.rank = staff.rankOf(session.id);
    session.staff = staff.can(session, 'staff');
    session.leadership = staff.can(session, 'leadership');
    session.sysadmin = staff.can(session, 'manageStaff');
  }
  req.user = session;
  res.locals.user = session;
  next();
}

function loginRedirect(req, res) {
  if (!config.loginEnabled) return res.status(503).send('Discord login is not set up yet (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET).');
  const state = crypto.randomBytes(16).toString('base64url');
  const next = typeof req.query.next === 'string' && req.query.next.startsWith('/') && !req.query.next.startsWith('//') ? req.query.next : '/';
  setCookie(res, STATE_COOKIE, seal({ state, next }), 600);
  const scopes = ['identify'];
  if (config.discord.guildId) scopes.push('guilds.members.read');
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: config.discord.clientId,
    response_type: 'code',
    redirect_uri: `${baseUrl(req)}/auth/callback`,
    scope: scopes.join(' '),
    state,
    prompt: 'none',
  }).toString();
  res.redirect(url.toString());
}

async function callback(req, res) {
  const saved = unseal(req.cookies[STATE_COOKIE]);
  setCookie(res, STATE_COOKIE, '', 0);
  if (!saved || saved.state !== req.query.state || typeof req.query.code !== 'string') {
    return res.redirect('/?login=failed');
  }
  try {
    const token = await discord.exchangeCode(req.query.code, `${baseUrl(req)}/auth/callback`);
    const me = await discord.currentUser(token.access_token);
    let member = null;
    if (config.discord.guildId) member = await discord.memberWithUserToken(token.access_token).catch(() => null);
    const session = {
      id: me.id,
      username: me.username,
      name: (member && member.nick) || me.global_name || me.username,
      avatar: me.avatar,
      member: Boolean(member),
      token: token.access_token,
      checked: Date.now(),
      csrf: crypto.randomBytes(16).toString('base64url'),
      exp: Date.now() + Math.min(SESSION_DAYS * 86400_000, (token.expires_in || 604800) * 1000),
    };
    setCookie(res, COOKIE, seal(session), Math.floor((session.exp - Date.now()) / 1000));
    staff.rememberUser(session);
    // Staff land on their dashboard, members on their home page.
    res.redirect(!saved.next || saved.next === '/' ? (staff.rankOf(me.id) ? '/staff' : '/') : saved.next);
  } catch (err) {
    console.error(`[auth] Login failed: ${err.message}`);
    res.redirect('/?login=failed');
  }
}

function logout(req, res) {
  setCookie(res, COOKIE, '', 0);
  res.redirect('/');
}

function requireLogin(req, res, next) {
  if (req.user) return next();
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
}

function requireStaff(req, res, next) {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.staff) return res.status(403).send('Staff only.');
  next();
}

function requireSysadmin(req, res, next) {
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (!req.user.sysadmin) return res.status(403).send('System admins only.');
  next();
}

function checkCsrf(req, token) {
  return Boolean(req.user && token && token === req.user.csrf);
}

module.exports = { _seal: seal, sessionMiddleware, loginRedirect, callback, logout, requireLogin, requireStaff, requireSysadmin, checkCsrf };
