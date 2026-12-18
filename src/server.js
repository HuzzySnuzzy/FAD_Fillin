'use strict';

const path = require('node:path');
const express = require('express');
const config = require('./config');
const auth = require('./auth');
const store = require('./store');
const views = require('./views');
const discord = require('./discord');
const uploads = require('./uploads');
const { byId, validate } = require('./forms');
const updater = require('./updater');

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', true);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' https://cdn.discordapp.com data: blob:; style-src 'self'; script-src 'self'; form-action 'self' https://discord.com; frame-ancestors 'none'; base-uri 'none'",
  });
  next();
});

app.use(express.static(path.join(config.root, 'public'), { maxAge: '1h' }));
app.use('/branding', express.static(path.join(config.dataDir, 'branding'), { maxAge: '1h' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use(auth.sessionMiddleware);

const send = (res, html, status = 200) => res.status(status).type('html').send(html);
const showMessage = (res, user, title, text, status) => {
  const m = views.message(user, title, text, status);
  send(res, m.html, m.status);
};
const baseUrl = (req) => config.publicUrl || `${req.protocol}://${req.get('host')}`;
const filePath = (ref) => (f) => path.join(store.uploadDir(ref), f.stored);
const canSeeForm = (user, form) => !form.leadership || user.leadership;

// Runs a Discord side effect without letting a Discord outage break the page.
async function tryDiscord(what, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[discord] ${what} failed: ${err.message}`);
    return undefined;
  }
}

// ---------- Public pages ----------

app.get('/', (req, res) => send(res, views.home(req.user)));
app.get('/faq', (req, res) => send(res, views.faq(req.user)));
app.get('/rules', (req, res) => send(res, views.rules(req.user)));
app.get('/support-us', (req, res) => send(res, views.supportUs(req.user)));
app.get('/privacy', (req, res) => send(res, views.privacy(req.user)));
app.get('/discord', (req, res) => res.redirect(config.discord.inviteUrl));
app.get('/healthz', (req, res) => res.json({ ok: true, version: updater.version() }));

app.get('/login', auth.loginRedirect);
app.get('/auth/callback', auth.callback);
app.get('/logout', auth.logout);

// ---------- Forms ----------

app.get('/forms', (req, res) => send(res, views.formsHub(req.user)));

app.get('/forms/:id', (req, res) => {
  const form = byId(req.params.id);
  if (!form) return showMessage(res, req.user, 'Not found', 'That form does not exist. [See all forms](/forms).', 404);
  if (form.guide) return send(res, views.ageGuide(req.user));
  send(res, views.formPage(req.user, form));
});

app.post('/forms/:id', auth.requireLogin, async (req, res, next) => {
  try {
    const form = byId(req.params.id);
    if (!form || form.guide) return showMessage(res, req.user, 'Not found', 'That form does not exist.', 404);
    if (form.audience === 'member' && config.discord.guildId && !req.user.member) return send(res, views.formPage(req.user, form));

    const ref = store.newRef();
    const parsed = await uploads.parse(req, store.uploadDir(ref));
    if (!auth.checkCsrf(req, parsed.values._csrf)) return showMessage(res, req.user, 'Please try again', 'Your session changed. Go back, reload the page and send the form again.', 400);

    // One open request per form per person, so nobody floods the staff channel.
    const open = store.forUser(req.user.id).find((s) => s.formId === form.id && ['pending', 'needs_info'].includes(s.status));
    if (open) {
      return showMessage(res, req.user, 'You already have one open', `Your **${form.title}** request [${open.ref}](/me/${open.ref}) is still open. You can add more info to it there.`, 409);
    }

    const { errors, clean } = validate(form, parsed.values, parsed.files);
    if (parsed.problems.length) {
      const firstFile = form.fields.find((f) => f.type === 'file');
      if (firstFile) errors[firstFile.name] = [errors[firstFile.name], ...parsed.problems].filter(Boolean).join(' ');
    }
    if (Object.keys(errors).length) return send(res, views.formPage(req.user, form, { values: parsed.values, errors }), 422);

    const files = await parsed.save();
    const now = new Date().toISOString();
    const sub = store.create({
      ref,
      formId: form.id,
      userId: req.user.id,
      username: req.user.username,
      name: req.user.name,
      avatar: req.user.avatar,
      member: req.user.member,
      status: 'pending',
      fields: clean,
      files,
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, by: req.user.id, byName: req.user.name, action: 'submitted' }],
    });
    console.log(`[forms] ${sub.ref} ${form.id} from @${sub.username} (${sub.userId})`);

    const msgId = await tryDiscord('posting to the staff channel', () =>
      discord.postSubmission(sub, form, `${baseUrl(req)}/staff/${sub.ref}`, filePath(sub.ref)),
    );
    if (msgId) {
      sub.webhookMessageId = msgId;
      store.update(sub);
    }
    res.redirect(303, `/submitted/${sub.ref}`);
  } catch (err) {
    next(err);
  }
});

app.get('/submitted/:ref', auth.requireLogin, (req, res) => {
  const sub = store.byRef(req.params.ref);
  if (!sub || sub.userId !== req.user.id) return showMessage(res, req.user, 'Not found', 'No request with that code.', 404);
  send(res, views.submitted(req.user, sub, byId(sub.formId)));
});

// ---------- Member's own requests ----------

app.get('/me', auth.requireLogin, (req, res) => send(res, views.myList(req.user, store.forUser(req.user.id))));

app.get('/me/:ref', auth.requireLogin, (req, res) => {
  const sub = store.byRef(req.params.ref);
  if (!sub || sub.userId !== req.user.id) return showMessage(res, req.user, 'Not found', 'No request with that code.', 404);
  send(res, views.myDetail(req.user, sub, byId(sub.formId)));
});

app.post('/me/:ref/reply', auth.requireLogin, async (req, res, next) => {
  try {
    const sub = store.byRef(req.params.ref);
    if (!sub || sub.userId !== req.user.id) return showMessage(res, req.user, 'Not found', 'No request with that code.', 404);
    const form = byId(sub.formId);
    if (!['pending', 'needs_info'].includes(sub.status)) return res.redirect(303, `/me/${sub.ref}`);
    const parsed = await uploads.parse(req, store.uploadDir(sub.ref));
    if (!auth.checkCsrf(req, parsed.values._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and send it again.', 400);
    const note = String(parsed.values.note || '').trim().slice(0, 2000);
    const list = parsed.files.files || [];
    if (parsed.problems.length || (!note && !list.length) || list.length > 5) {
      const error = parsed.problems.join(' ') || (list.length > 5 ? 'At most 5 pictures at a time.' : 'Write a message or add a picture.');
      return send(res, views.myDetail(req.user, sub, form, { error }), 422);
    }
    const files = await parsed.save();
    sub.files.push(...files.map((f) => ({ ...f, field: '_reply' })));
    sub.filesPurged = false;
    sub.history.push({ at: new Date().toISOString(), by: req.user.id, byName: req.user.name, action: 'replied', note, files });
    sub.status = 'pending';
    sub.lastAction = 'member added more info';
    await store.update(sub);
    const link = `${baseUrl(req)}/staff/${sub.ref}`;
    await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, link));
    await tryDiscord('posting the reply note', () =>
      discord.postNote(form, `📎 **${sub.name}** (@${sub.username}) added more info to **${sub.ref}**${files.length ? ` with ${files.length} picture(s)` : ''}: ${link}`),
    );
    res.redirect(303, `/me/${sub.ref}`);
  } catch (err) {
    next(err);
  }
});

// Pictures: visible to the member who sent them and to staff who may see that form.
app.get('/files/:ref/:name', auth.requireLogin, (req, res) => {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  const allowed = sub && (sub.userId === req.user.id || (req.user.staff && canSeeForm(req.user, form)));
  const file = allowed && sub.files.find((f) => f.stored === req.params.name);
  if (!file || sub.filesPurged) return res.status(404).send('Not found');
  res.set('Cache-Control', 'private, max-age=3600');
  res.type(file.type).sendFile(filePath(sub.ref)(file));
});

// ---------- Staff ----------

app.get('/staff', auth.requireStaff, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'open';
  const formId = typeof req.query.form === 'string' ? req.query.form : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().replace(/^@/, '') : '';
  const subs = store.all().filter((s) => {
    const form = byId(s.formId);
    if (!form || !canSeeForm(req.user, form)) return false;
    if (status === 'open' && !['pending', 'needs_info'].includes(s.status)) return false;
    if (!['open', 'all'].includes(status) && s.status !== status) return false;
    if (formId && s.formId !== formId) return false;
    if (q && !(s.ref.toLowerCase().includes(q) || s.username.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.userId === q)) return false;
    return true;
  });
  send(res, views.staffList(req.user, subs, { status, formId, q }));
});

app.get('/staff/:ref', auth.requireStaff, (req, res) => {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  if (!sub || !canSeeForm(req.user, form)) return showMessage(res, req.user, 'Not found', 'No request with that code.', 404);
  send(res, views.staffDetail(req.user, sub, form, { info: req.query.done ? 'Saved.' : '' }));
});

const DM_TEXT = {
  approved: (form, sub) => `✅ Your **${form.title}** request (${sub.ref}) on Furries After Dark was approved!`,
  denied: (form, sub) => `Your **${form.title}** request (${sub.ref}) on Furries After Dark was not approved.`,
  needs_info: (form, sub) => `Staff need a bit more info for your **${form.title}** request (${sub.ref}) on Furries After Dark.`,
};

app.post('/staff/:ref/action', auth.requireStaff, async (req, res, next) => {
  try {
    const sub = store.byRef(req.params.ref);
    const form = sub && byId(sub.formId);
    if (!sub || !canSeeForm(req.user, form)) return showMessage(res, req.user, 'Not found', 'No request with that code.', 404);
    if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
    const action = String(req.body.action || '');
    const note = String(req.body.note || '').trim().slice(0, 2000);
    if (!['approved', 'denied', 'needs_info', 'note', 'closed', 'reopened'].includes(action)) return res.redirect(303, `/staff/${sub.ref}`);
    if (['needs_info', 'denied', 'note'].includes(action) && !note) {
      return send(res, views.staffDetail(req.user, sub, form, { error: 'Write a message first: the member (or staff, for a note) needs to know why.' }), 422);
    }

    const internal = action === 'note';
    sub.history.push({ at: new Date().toISOString(), by: req.user.id, byName: req.user.name, action, note, internal });
    if (!internal) {
      sub.status = action === 'reopened' ? 'pending' : action;
      sub.lastAction = `${actionLabel(action)} by ${req.user.name}`;
    }
    await store.update(sub);

    const link = `${baseUrl(req)}/staff/${sub.ref}`;
    const results = [];
    if (action === 'approved' && form.approveRole === 'artist' && config.discord.artistRoleId) {
      const ok = await tryDiscord('giving the artist role', () => discord.addRole(sub.userId, config.discord.artistRoleId, `${sub.ref} approved by ${req.user.username}`));
      results.push(ok ? 'Role given.' : 'Could not give the role automatically: give it in Discord.');
    }
    if (DM_TEXT[action]) {
      const text = `${DM_TEXT[action](form, sub)}${note ? `\n\n> ${note.replace(/\n/g, '\n> ')}` : ''}${
        action === 'needs_info' ? `\n\nAdd it here: ${baseUrl(req)}/me/${sub.ref}` : ''
      }`;
      const dm = await tryDiscord('sending the DM', () => discord.dmUser(sub.userId, text));
      if (discord.botEnabled() && config.discord.dmOnUpdate) results.push(dm ? 'Member was DMed.' : 'Could not DM the member (DMs closed?). Tell them in their ticket.');
    }
    if (!internal) {
      await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, link));
      await tryDiscord('posting the status note', () =>
        discord.postNote(form, `**${sub.ref}** (${sub.name}, ${form.title}): ${actionLabel(action)} by **${req.user.name}**${note ? `: ${note}` : ''}`),
      );
    }
    send(res, views.staffDetail(req.user, sub, form, { info: ['Saved.', ...results].join(' ') }));
  } catch (err) {
    next(err);
  }
});

function actionLabel(action) {
  return { approved: 'approved', denied: 'denied', needs_info: 'more info requested', closed: 'closed', reopened: 'reopened', note: 'note' }[action];
}

// ---------- Errors ----------

app.use((req, res) => showMessage(res, req.user, 'Not found', "There's nothing at this address. [Go home](/).", 404));

app.use((err, req, res, _next) => {
  console.error(`[error] ${req.method} ${req.originalUrl}: ${err.stack || err.message}`);
  showMessage(res, req.user, 'Something went wrong', 'That did not work. Please try again in a minute, or tell staff in a ticket.', 500);
});

// ---------- Start ----------

function start() {
  if (!config.loginEnabled) console.warn('[setup] DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET not set: the site works, but nobody can log in or send forms yet.');
  if (!config.discord.staffWebhook) console.warn('[setup] STAFF_WEBHOOK_URL not set: forms are saved on the site but not posted to Discord.');
  if (!config.discord.guildId) console.warn('[setup] DISCORD_GUILD_ID not set: staff can only be set with STAFF_USER_IDS, and membership is not checked.');
  if (!config.discord.leadershipWebhook) console.warn('[setup] LEADERSHIP_WEBHOOK_URL not set: leadership requests are only visible on the website.');

  store.purgeOldUploads();
  setInterval(store.purgeOldUploads, 6 * 3600_000).unref();

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`FAD site listening on port ${config.port} (version ${updater.version()})`);
  });

  const shutdown = (code) => {
    server.close(() => store.flush().finally(() => process.exit(code)));
    setTimeout(() => process.exit(code), 5000).unref();
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  updater.start(() => shutdown(updater.RESTART_CODE));
}

if (require.main === module) start();

module.exports = { app };
