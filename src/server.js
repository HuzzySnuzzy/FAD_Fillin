'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const config = require('./config');
const auth = require('./auth');
const store = require('./store');
const views = require('./views');
const discord = require('./discord');
const uploads = require('./uploads');
const ai = require('./ai');
const staff = require('./staff');
const guidance = require('./guidance');
const settings = require('./settings');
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
const canSeeForm = (user, form) => staff.can(user, 'view', form);
const isOpen = (sub) => ['pending', 'needs_info'].includes(sub.status);
const ROLE_FOR = { artist: () => config.discord.artistRoleId, age: () => config.discord.ageRoleId };

// Runs a Discord side effect without letting a Discord outage break the page.
async function tryDiscord(what, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[discord] ${what} failed: ${err.message}`);
    return undefined;
  }
}

function addEvent(sub, user, action, extra = {}) {
  const ev = { at: new Date().toISOString(), by: user.id, byName: user.name, role: extra.role || 'staff', action, ...extra };
  if (ev.role === 'staff' && user.rank) ev.byRank = staff.rankLabel(user.rank);
  sub.history.push(ev);
  return ev;
}

// Age-verification pictures are deleted as soon as the ticket is decided.
function purgeSensitive(sub, form) {
  if (!form.sensitive || isOpen(sub) || sub.filesPurged) return;
  fs.rmSync(store.uploadDir(sub.ref), { recursive: true, force: true });
  sub.filesPurged = true;
}

async function notifyMember(sub, form, text, link) {
  if (!discord.botEnabled() || !config.discord.dmOnUpdate) return null;
  const ok = await tryDiscord('sending a DM', () => discord.dmUser(sub.userId, `${text}\n\nOpen your ticket: ${link}`));
  return Boolean(ok);
}

// Claude as the author of automatic messages, under the name set on the Settings page.
const claudeUser = () => ({ id: 'claude', name: settings.aiName() });

// Claude's pre-check, plus the optional automations. Runs in the background.
function runTriage(sub, base) {
  const form = byId(sub.formId);
  if (!ai.allowedFor(form)) return Promise.resolve();
  return ai.enqueue(async () => {
    try {
      sub.ai = await ai.triage(sub, form, views.site(), filePath(sub.ref));
      const r = sub.ai.result;
      console.log(`[ai] ${sub.ref}: ${r.recommendation}, ${r.priority}`);
      const memberLink = `${base}/me/${sub.ref}`;
      // Claude only talks to the member until a staff member claims or answers the ticket.
      const staffActed = Boolean(sub.claimedBy) || sub.history.some((h) => h.role === 'staff' && !h.internal);
      const publicEvents = sub.history.filter((h) => !h.internal && ['member', 'staff', 'claude'].includes(h.role || 'member'));
      const memberSpokeLast = publicEvents.length > 0 && (publicEvents.at(-1).role || 'member') === 'member';
      const mode = settings.get('aiChat') ? 'chat' : settings.get('aiAnswerObvious') ? 'answer' : null;
      const claudeReplies = sub.history.filter((h) => h.action === 'claude_reply').length;
      let spoke = false;

      if (mode && !staffActed && memberSpokeLast && isOpen(sub) && claudeReplies < (mode === 'chat' ? 6 : 2)) {
        const out = await ai.respond(sub, form, views.site(), filePath(sub.ref), mode);
        sub.ai.lastRespond = { at: new Date().toISOString(), mode, replied: Boolean(out.reply), heldBack: out.heldBack, reason: out.reason };
        if (out.reply) {
          addEvent(sub, claudeUser(), 'claude_reply', { role: 'claude', note: out.reply });
          if (out.asksMember) {
            sub.status = 'needs_info';
            sub.lastAction = 'Claude asked the member something';
          }
          spoke = true;
          console.log(`[ai] ${sub.ref}: Claude replied (${mode})`);
          await notifyMember(sub, form, `🤖 There's a new automatic reply on your **${form.title}** ticket (${sub.ref}). A staff member will still look at it.`, memberLink);
        }
      }

      if (
        !spoke &&
        settings.get('aiAutoAsk') &&
        r.recommendation === 'ask_for_info' &&
        r.missing.length &&
        r.suggested_reply &&
        !staffActed &&
        sub.status === 'pending' &&
        sub.history.filter((h) => h.action === 'auto_ask').length < 2
      ) {
        addEvent(sub, claudeUser(), 'auto_ask', { role: 'claude', note: r.suggested_reply });
        sub.status = 'needs_info';
        sub.lastAction = 'Claude asked for missing info';
        await notifyMember(sub, form, `Your **${form.title}** ticket (${sub.ref}) on Furries After Dark is missing something.`, memberLink);
      }
      sub.aiError = null;
    } catch (err) {
      console.warn(`[ai] ${sub.ref}: ${err.message}`);
      sub.aiError = err.message;
    }
    await store.update(sub);
    await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, `${base}/staff/${sub.ref}`));
  });
}

// ---------- Public pages ----------

app.get('/', (req, res) => send(res, req.user ? views.memberHome(req.user, store.forUser(req.user.id)) : views.home(null)));
app.get('/faq', (req, res) => send(res, views.faq(req.user)));
app.get('/rules', (req, res) => send(res, views.rules(req.user)));
app.get('/support-us', (req, res) => send(res, views.supportUs(req.user)));
app.get('/privacy', (req, res) => send(res, views.privacy(req.user)));
app.get('/discord', (req, res) => res.redirect(config.discord.inviteUrl));
app.get('/healthz', (req, res) => res.json({ ok: true, version: updater.version() }));

app.get('/login', auth.loginRedirect);
app.get('/auth/callback', auth.callback);
app.get('/logout', auth.logout);

// ---------- Opening a ticket ----------

app.get('/forms', (req, res) => res.redirect(301, '/tickets'));
app.get('/forms/:id', (req, res) => res.redirect(301, `/tickets/new/${encodeURIComponent(req.params.id)}`));
app.get('/tickets', (req, res) => send(res, views.ticketsHub(req.user)));

app.get('/tickets/new/:id', (req, res) => {
  const form = byId(req.params.id);
  if (!form) return showMessage(res, req.user, 'Not found', 'That ticket type does not exist. [See all ticket types](/tickets).', 404);
  send(res, views.formPage(req.user, form));
});

app.post('/tickets/new/:id', auth.requireLogin, async (req, res, next) => {
  try {
    const form = byId(req.params.id);
    if (!form) return showMessage(res, req.user, 'Not found', 'That ticket type does not exist.', 404);
    if (form.audience === 'member' && config.discord.guildId && !req.user.member) return send(res, views.formPage(req.user, form));

    const ref = store.newRef();
    const parsed = await uploads.parse(req, store.uploadDir(ref));
    if (!auth.checkCsrf(req, parsed.values._csrf)) return showMessage(res, req.user, 'Please try again', 'Your session changed. Go back, reload the page and send it again.', 400);

    // One open ticket per type per person, so nobody floods the queue.
    const open = store.forUser(req.user.id).find((s) => s.formId === form.id && isOpen(s));
    if (open) {
      return showMessage(res, req.user, 'You already have one open', `Your **${form.title}** ticket [${open.ref}](/me/${open.ref}) is still open. Add to it there.`, 409);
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
      history: [{ at: now, by: req.user.id, byName: req.user.name, role: 'member', action: 'submitted' }],
    });
    console.log(`[tickets] ${sub.ref} ${form.id} from @${sub.username} (${sub.userId})`);

    const base = baseUrl(req);
    const msgId = await tryDiscord('posting to the staff channel', () => discord.postSubmission(sub, form, `${base}/staff/${sub.ref}`, filePath(sub.ref)));
    if (msgId) {
      sub.webhookMessageId = msgId;
      store.update(sub);
    }
    runTriage(sub, base);
    res.redirect(303, `/me/${sub.ref}?new=1`);
  } catch (err) {
    next(err);
  }
});

// ---------- Member's own tickets ----------

app.get('/me', auth.requireLogin, (req, res) => send(res, views.myList(req.user, store.forUser(req.user.id))));

function ownTicket(req, res) {
  const sub = store.byRef(req.params.ref);
  if (!sub || sub.userId !== req.user.id) {
    showMessage(res, req.user, 'Not found', 'No ticket with that code.', 404);
    return null;
  }
  return sub;
}

app.get('/me/:ref', auth.requireLogin, (req, res) => {
  const sub = ownTicket(req, res);
  if (sub) send(res, views.myDetail(req.user, sub, byId(sub.formId), { justOpened: Boolean(req.query.new) }));
});

app.post('/me/:ref/reply', auth.requireLogin, async (req, res, next) => {
  try {
    const sub = ownTicket(req, res);
    if (!sub) return;
    const form = byId(sub.formId);
    if (!isOpen(sub)) return res.redirect(303, `/me/${sub.ref}`);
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
    addEvent(sub, req.user, 'replied', { role: 'member', note, files });
    sub.status = 'pending';
    sub.lastAction = 'member replied';
    await store.update(sub);
    const base = baseUrl(req);
    const link = `${base}/staff/${sub.ref}`;
    await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, link));
    await tryDiscord('posting the reply note', () =>
      discord.postNote(form, `💬 **${sub.name}** (@${sub.username}) replied on **${sub.ref}**${sub.claimedByName ? ` (claimed by ${sub.claimedByName})` : ''}${files.length ? ` with ${files.length} picture(s)` : ''}: ${link}`),
    );
    runTriage(sub, base);
    res.redirect(303, `/me/${sub.ref}`);
  } catch (err) {
    next(err);
  }
});

app.post('/me/:ref/close', auth.requireLogin, async (req, res) => {
  const sub = ownTicket(req, res);
  if (!sub) return;
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  const form = byId(sub.formId);
  if (isOpen(sub)) {
    addEvent(sub, req.user, 'closed', { role: 'member' });
    sub.status = 'closed';
    sub.lastAction = 'closed by the member';
    purgeSensitive(sub, form);
    await store.update(sub);
    await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, `${baseUrl(req)}/staff/${sub.ref}`));
  }
  res.redirect(303, `/me/${sub.ref}`);
});

// Small JSON endpoint the ticket page polls, so new messages show up without reloading.
app.get('/api/tickets/:ref/stamp', auth.requireLogin, (req, res) => {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  if (!sub || (sub.userId !== req.user.id && !canSeeForm(req.user, form))) return res.status(404).json({});
  res.set('Cache-Control', 'no-store').json({ stamp: `${sub.updatedAt}|${sub.history.length}|${sub.ai ? sub.ai.at : ''}` });
});

// Pictures: visible to the member who sent them and to staff who may see that ticket type.
app.get('/files/:ref/:name', auth.requireLogin, (req, res) => {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  const allowed = sub && (sub.userId === req.user.id || canSeeForm(req.user, form));
  const file = allowed && sub.files.find((f) => f.stored === req.params.name);
  if (!file || sub.filesPurged) return res.status(404).send('Not found');
  res.set('Cache-Control', form.sensitive ? 'no-store' : 'private, max-age=3600');
  res.type(file.type).sendFile(filePath(sub.ref)(file));
});

// ---------- Staff ----------

const PRIORITY = { urgent: 0, high: 1, normal: 2, low: 3 };

app.get('/staff', auth.requireStaff, (req, res) => {
  const visible = store.all().filter((s) => {
    const form = byId(s.formId);
    return form && canSeeForm(req.user, form);
  });
  const open = visible.filter(isOpen);
  const dayAgo = Date.now() - 86400_000;
  const queueOrder = (a, b) =>
    (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) ||
    (PRIORITY[a.ai?.result?.priority] ?? 2) - (PRIORITY[b.ai?.result?.priority] ?? 2) ||
    (a.updatedAt || a.createdAt).localeCompare(b.updatedAt || b.createdAt);
  const stats = {
    pending: open.filter((s) => s.status === 'pending').length,
    unclaimed: open.filter((s) => !s.claimedBy).length,
    mine: open.filter((s) => s.claimedBy === req.user.id).length,
    needsInfo: open.filter((s) => s.status === 'needs_info').length,
    hot: open.filter((s) => s.status === 'pending' && ['urgent', 'high'].includes(s.ai?.result?.priority)).length,
    done24: visible.filter((s) => !isOpen(s) && new Date(s.updatedAt || s.createdAt).getTime() > dayAgo).length,
  };
  const activity = visible
    .flatMap((sub) => (sub.history || []).map((h) => ({ sub, h })))
    .sort((a, b) => b.h.at.localeCompare(a.h.at))
    .slice(0, 10);
  send(
    res,
    views.staffDashboard(req.user, {
      stats,
      attention: open.filter((s) => s.status === 'pending' && s.claimedBy !== req.user.id).sort(queueOrder).slice(0, 6),
      mine: open.filter((s) => s.claimedBy === req.user.id).sort(queueOrder).slice(0, 6),
      activity,
      guidance: ai.enabled() ? guidance.visibleTo(req.user, false).slice(0, 3) : [],
    }),
  );
});

app.get('/staff/queue', auth.requireStaff, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'open';
  const formId = typeof req.query.form === 'string' ? req.query.form : '';
  const who = typeof req.query.who === 'string' ? req.query.who : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().replace(/^@/, '') : '';
  let subs = store.all().filter((s) => {
    const form = byId(s.formId);
    if (!form || !canSeeForm(req.user, form)) return false;
    if (status === 'open' && !isOpen(s)) return false;
    if (!['open', 'all'].includes(status) && s.status !== status) return false;
    if (formId && s.formId !== formId) return false;
    if (who === 'mine' && s.claimedBy !== req.user.id) return false;
    if (who === 'unclaimed' && s.claimedBy) return false;
    if (q && !(s.ref.toLowerCase().includes(q) || s.username.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.userId === q)) return false;
    return true;
  });
  if (status === 'open' || status === 'pending') {
    // Queue order: waiting for staff first, then by Claude's priority, then oldest first.
    subs = subs.sort(
      (a, b) =>
        (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) ||
        (PRIORITY[a.ai?.result?.priority] ?? 2) - (PRIORITY[b.ai?.result?.priority] ?? 2) ||
        a.updatedAt.localeCompare(b.updatedAt),
    );
  }
  send(res, views.staffList(req.user, subs, { status, formId, who, q }));
});

function staffTicket(req, res) {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  if (!sub || !canSeeForm(req.user, form)) {
    showMessage(res, req.user, 'Not found', 'No ticket with that code.', 404);
    return [null, null];
  }
  return [sub, form];
}

// ---------- Staff guidance (Claude, following FAD's rules) ----------

const canSeeAllGuidance = (user) => staff.can(user, 'leadership');
const guidanceFile = (id) => (f) => path.join(guidance.dir(id), f.stored);

function ownGuidance(req, res) {
  const g = guidance.byId(req.params.id);
  if (!g || (g.by !== req.user.id && !canSeeAllGuidance(req.user))) {
    showMessage(res, req.user, 'Not found', 'No guidance with that code.', 404);
    return null;
  }
  return g;
}

function runGuidance(g) {
  return ai.enqueue(async () => {
    try {
      const { model, result } = await ai.guidance(g, views.site(), guidanceFile(g.id));
      Object.assign(g, { status: 'done', model, result, error: null });
    } catch (err) {
      console.warn(`[ai] guidance ${g.id}: ${err.message}`);
      Object.assign(g, { status: 'failed', error: err.message });
    }
    await guidance.update(g);
  });
}

app.get('/staff/guidance', auth.requireStaff, (req, res) => send(res, views.guidanceHome(req.user, guidance.visibleTo(req.user, canSeeAllGuidance(req.user)))));

app.post('/staff/guidance', auth.requireStaff, async (req, res, next) => {
  try {
    if (!ai.enabled()) return showMessage(res, req.user, 'Claude is off', 'Guidance needs Claude: add an Anthropic API key in the server settings.', 503);
    const id = guidance.newId();
    const parsed = await uploads.parse(req, guidance.dir(id));
    if (!auth.checkCsrf(req, parsed.values._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
    const situation = String(parsed.values.situation || '').trim().slice(0, 4000);
    const shots = parsed.files.shots || [];
    const ticketRef = String(parsed.values.ticketRef || '').trim().toUpperCase().slice(0, 12);
    let error = parsed.problems.join(' ');
    if (!error && !situation && !shots.length) error = 'Add some screenshots or describe what happened.';
    if (!error && shots.length > 8) error = 'At most 8 screenshots.';
    if (error) return send(res, views.guidanceHome(req.user, guidance.visibleTo(req.user, canSeeAllGuidance(req.user)), { error, situation, ticketRef }), 422);
    const now = new Date().toISOString();
    const g = guidance.create({
      id,
      by: req.user.id,
      byName: req.user.name,
      byRank: staff.rankLabel(req.user.rank),
      situation,
      ticketRef: /^FAD-[A-Z0-9]{6}$/.test(ticketRef) ? ticketRef : '',
      files: await parsed.save(),
      status: 'thinking',
      followups: [],
      createdAt: now,
      updatedAt: now,
    });
    runGuidance(g);
    res.redirect(303, `/staff/guidance/${g.id}`);
  } catch (err) {
    next(err);
  }
});

app.get('/staff/guidance/:id', auth.requireStaff, (req, res) => {
  const g = ownGuidance(req, res);
  if (!g) return;
  const sub = g.ticketRef && store.byRef(g.ticketRef);
  const ticket = sub && canSeeForm(req.user, byId(sub.formId)) ? sub : null;
  send(res, views.guidanceDetail(req.user, g, { ticket, info: req.query.added ? `Added to ${g.ticketRef} as a staff-only note.` : '' }));
});

app.get('/api/guidance/:id/stamp', auth.requireStaff, (req, res) => {
  const g = guidance.byId(req.params.id);
  if (!g || (g.by !== req.user.id && !canSeeAllGuidance(req.user))) return res.status(404).json({});
  res.set('Cache-Control', 'no-store').json({ stamp: `${g.status}|${g.updatedAt}|${(g.followups || []).length}` });
});

app.post('/staff/guidance/:id/ask', auth.requireStaff, async (req, res) => {
  const g = ownGuidance(req, res);
  if (!g) return;
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  const question = String(req.body.question || '').trim().slice(0, 2000);
  if (!question || g.status !== 'done') return res.redirect(303, `/staff/guidance/${g.id}`);
  const f = { at: new Date().toISOString(), by: req.user.name, question, answer: null };
  try {
    f.answer = await ai.enqueue(() => ai.guidanceFollowUp(g, views.site(), guidanceFile(g.id), question));
  } catch (err) {
    console.warn(`[ai] guidance follow-up ${g.id}: ${err.message}`);
    f.error = 'Claude could not answer right now. Try again in a minute.';
  }
  g.followups.push(f);
  await guidance.update(g);
  res.redirect(303, `/staff/guidance/${g.id}#followups`);
});

app.post('/staff/guidance/:id/to-ticket', auth.requireStaff, async (req, res) => {
  const g = ownGuidance(req, res);
  if (!g) return;
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  const sub = g.ticketRef && store.byRef(g.ticketRef);
  if (!sub || !canSeeForm(req.user, byId(sub.formId)) || !g.result) return res.redirect(303, `/staff/guidance/${g.id}`);
  const r = g.result;
  const note = `Guidance ${g.id} from Claude:\n${r.summary}\n\nRules: ${r.rules.map((x) => x.rule).join(', ') || 'none broken'}\n\nSteps:\n${r.steps
    .map((x, i) => `${i + 1}. ${x.title}: ${x.detail}`)
    .join('\n')}`.slice(0, 4000);
  addEvent(sub, req.user, 'note', { note, internal: true });
  await store.update(sub);
  res.redirect(303, `/staff/guidance/${g.id}?added=1`);
});

app.get('/guidance-files/:id/:name', auth.requireStaff, (req, res) => {
  const g = guidance.byId(req.params.id);
  const file = g && (g.by === req.user.id || canSeeAllGuidance(req.user)) && !g.filesPurged && g.files.find((f) => f.stored === req.params.name);
  if (!file) return res.status(404).send('Not found');
  res.set('Cache-Control', 'private, max-age=3600');
  res.type(file.type).sendFile(guidanceFile(g.id)(file));
});

app.get('/staff/:ref', auth.requireStaff, (req, res) => {
  const [sub, form] = staffTicket(req, res);
  if (sub) send(res, views.staffDetail(req.user, sub, form));
});

const DM_TEXT = {
  approved: (form, sub) => `✅ Your **${form.title}** ticket (${sub.ref}) on Furries After Dark was approved!`,
  denied: (form, sub) => `Your **${form.title}** ticket (${sub.ref}) on Furries After Dark was not approved.`,
  reply: (form, sub) => `💬 Staff replied on your **${form.title}** ticket (${sub.ref}) on Furries After Dark.`,
  closed: (form, sub) => `Your **${form.title}** ticket (${sub.ref}) on Furries After Dark was closed.`,
};
const LABEL = {
  approved: 'approved',
  denied: 'denied',
  reply: 'replied',
  closed: 'closed',
  reopened: 'reopened',
  note: 'note',
  claim: 'claimed',
  unclaim: 'unclaimed',
};

app.post('/staff/:ref/action', auth.requireStaff, async (req, res, next) => {
  try {
    const [sub, form] = staffTicket(req, res);
    if (!sub) return;
    if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
    const action = String(req.body.action || '');
    const note = String(req.body.note || '').trim().slice(0, 2000);
    if (!LABEL[action]) return res.redirect(303, `/staff/${sub.ref}`);
    const reopening = action === 'reply' && !isOpen(sub);
    if ((['approved', 'denied', 'closed', 'reopened'].includes(action) || reopening) && !staff.can(req.user, 'decide', form)) {
      return send(res, views.staffDetail(req.user, sub, form, { error: 'Trainees can reply and leave notes; a moderator or higher approves, denies and closes.', draft: note }), 403);
    }
    if (['reply', 'denied', 'note'].includes(action) && !note) {
      return send(res, views.staffDetail(req.user, sub, form, { error: 'Write a message first.', draft: note }), 422);
    }

    const results = [];
    if (action === 'claim' || action === 'unclaim') {
      sub.claimedBy = action === 'claim' ? req.user.id : null;
      sub.claimedByName = action === 'claim' ? req.user.name : null;
      addEvent(sub, req.user, action, { internal: true });
      await store.update(sub);
      return send(res, views.staffDetail(req.user, sub, form, { info: action === 'claim' ? 'Claimed: it shows as yours in the queue.' : 'Unclaimed.' }));
    }

    const internal = action === 'note';
    addEvent(sub, req.user, action, { note, internal });
    if (!internal) {
      sub.status = { reply: 'needs_info', reopened: 'pending' }[action] || action;
      sub.lastAction = `${LABEL[action]} by ${req.user.name}`;
      if (!sub.claimedBy) {
        sub.claimedBy = req.user.id;
        sub.claimedByName = req.user.name;
      }
    }
    purgeSensitive(sub, form);
    await store.update(sub);

    const base = baseUrl(req);
    const roleId = action === 'approved' && form.approveRole && ROLE_FOR[form.approveRole]();
    if (roleId) {
      const ok = await tryDiscord('giving the role', () => discord.addRole(sub.userId, roleId, `${sub.ref} approved by ${req.user.username}`));
      results.push(ok ? 'Role given.' : 'Could not give the role automatically: give it in Discord.');
    } else if (action === 'approved' && form.approveRole) {
      results.push('Give the role in Discord (automatic roles need the bot token and role ID).');
    }
    if (DM_TEXT[action]) {
      const dm = await notifyMember(sub, form, `${DM_TEXT[action](form, sub)}${note && action !== 'reply' ? `\n\n> ${note.replace(/\n/g, '\n> ')}` : ''}`, `${base}/me/${sub.ref}`);
      if (dm === false) results.push('Could not DM the member (DMs closed?). They will see it when they open the site.');
      if (dm) results.push('Member was DMed.');
    }
    if (!internal) await tryDiscord('updating the staff message', () => discord.updateSubmissionMessage(sub, form, `${base}/staff/${sub.ref}`));
    if (form.sensitive && sub.filesPurged) results.push('ID pictures deleted.');
    send(res, views.staffDetail(req.user, sub, form, { info: ['Saved.', ...results].join(' ') }));
  } catch (err) {
    next(err);
  }
});

// Claude writes a reply for staff to edit. Returns JSON for the page's script.
app.post('/staff/:ref/ai-draft', auth.requireStaff, async (req, res) => {
  const sub = store.byRef(req.params.ref);
  const form = sub && byId(sub.formId);
  if (!sub || !canSeeForm(req.user, form)) return res.status(404).json({ error: 'Not found' });
  if (!auth.checkCsrf(req, req.body._csrf)) return res.status(400).json({ error: 'Reload the page and try again.' });
  if (!ai.allowedFor(form)) return res.status(400).json({ error: 'Claude is not used for this ticket type.' });
  try {
    const hint = String(req.body.hint || '').trim().slice(0, 1000);
    const text = await ai.enqueue(() => ai.draftReply(sub, form, views.site(), filePath(sub.ref), hint));
    res.json({ text });
  } catch (err) {
    console.warn(`[ai] draft for ${sub.ref}: ${err.message}`);
    res.status(502).json({ error: 'Claude could not write a draft right now. Try again in a minute.' });
  }
});

app.post('/staff/:ref/ai-check', auth.requireStaff, async (req, res) => {
  const [sub] = staffTicket(req, res);
  if (!sub) return;
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  await runTriage(sub, baseUrl(req));
  res.redirect(303, `/staff/${sub.ref}`);
});

// ---------- System admin: staff ranks ----------

app.get('/admin/staff', auth.requireSysadmin, (req, res) => send(res, views.adminStaff(req.user)));

app.get('/admin/settings', auth.requireSysadmin, (req, res) => send(res, views.adminSettings(req.user, settings.list(), settings.lastChange(), { saved: Boolean(req.query.saved) })));

app.post('/admin/settings', auth.requireSysadmin, (req, res) => {
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  settings.setAll(Object.fromEntries(Object.entries(settings.DEFS).map(([k, d]) => [k, d.type ? req.body[k] : req.body[k] === 'on'])), req.user);
  res.redirect(303, '/admin/settings?saved=1');
});

app.post('/admin/staff', auth.requireSysadmin, async (req, res) => {
  if (!auth.checkCsrf(req, req.body._csrf)) return showMessage(res, req.user, 'Please try again', 'Reload the page and try again.', 400);
  const id = String(req.body.id || '').trim().replace(/[<@!>]/g, '');
  const rank = req.body.rank === 'none' ? null : String(req.body.rank || '');
  let before;
  try {
    before = staff.setRank(id, rank, req.user);
  } catch (err) {
    return send(res, views.adminStaff(req.user, { error: err.message, id }), 422);
  }
  const results = [];
  // Look up the name of someone who hasn't logged in yet.
  if (!staff.knownUser(id) && discord.botEnabled()) {
    const u = await tryDiscord('looking up the user', () => discord.getUser(id));
    if (u) staff.rememberUser({ id: u.id, username: u.username, name: u.global_name || u.username, avatar: u.avatar });
  }
  // Keep Discord roles in step with the rank, when set up.
  const oldRole = staff.discordRoleFor(before);
  const newRole = staff.discordRoleFor(rank);
  if (oldRole !== newRole && discord.botEnabled() && config.discord.guildId) {
    const why = `Rank set to ${staff.rankLabel(rank) || 'none'} by ${req.user.username} on the website`;
    if (oldRole) results.push((await tryDiscord('removing the old rank role', () => discord.removeRole(id, oldRole, why))) ? 'Old Discord role removed.' : 'Could not remove the old Discord role.');
    if (newRole) results.push((await tryDiscord('giving the rank role', () => discord.addRole(id, newRole, why))) ? 'Discord role given.' : 'Could not give the Discord role (is the bot role above it?).');
  }
  const who = staff.knownUser(id)?.name || id;
  console.log(`[staff] ${req.user.username} set ${id} from ${before || 'none'} to ${rank || 'none'}`);
  send(res, views.adminStaff(req.user, { info: [`${who} is now ${rank ? staff.rankLabel(rank) : 'not staff'}.`, ...results].join(' ') }));
});

// ---------- Errors ----------

app.use((req, res) => showMessage(res, req.user, 'Not found', "There's nothing at this address. [Go home](/).", 404));

app.use((err, req, res, _next) => {
  console.error(`[error] ${req.method} ${req.originalUrl}: ${err.stack || err.message}`);
  showMessage(res, req.user, 'Something went wrong', 'That did not work. Please try again in a minute.', 500);
});

// ---------- Start ----------

function start() {
  if (!config.loginEnabled) console.warn('[setup] DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET not set: the site works, but nobody can log in or open tickets yet.');
  if (!config.discord.staffWebhook) console.warn('[setup] STAFF_WEBHOOK_URL not set: new tickets are not announced in Discord (they are still on the site).');
  if (!config.discord.guildId) console.warn('[setup] DISCORD_GUILD_ID not set: staff can only be set with STAFF_USER_IDS, and membership is not checked.');
  if (!config.discord.botToken) console.warn('[setup] DISCORD_BOT_TOKEN not set: members are not DMed when staff reply, and roles are not given automatically.');
  console.log(ai.enabled() ? `[ai] Claude is on (${config.ai.model}). Answer obvious questions: ${settings.get('aiAnswerObvious')}, chat: ${settings.get('aiChat')}, ask for missing info: ${settings.get('aiAutoAsk')}.` : '[ai] Claude is off (no ANTHROPIC_API_KEY).');

  store.purgeOldUploads();
  guidance.purgeOld();
  setInterval(() => {
    store.purgeOldUploads();
    guidance.purgeOld();
  }, 6 * 3600_000).unref();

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

module.exports = { app, runTriage };
