'use strict';
// Guidance: staff show Claude screenshots and get steps that follow FAD's rules.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d7e1b40000000049454e44ae426082', 'hex');

const guidanceResult = {
  summary: 'Member A keeps pinging member B after being asked to stop.',
  rules: [{ rule: '4. Chat Conduct', quote: 'We will not tolerate you ignoring a request to stop interacting with them.', why: 'B asked A to stop twice.' }],
  severity: 'moderate',
  steps: [
    { title: 'Screenshot the messages', detail: 'Keep the pings and the request to stop.' },
    { title: 'Warn member A in DMs', detail: 'Use the message below.' },
  ],
  messages: [{ to: 'Member A', text: 'Hey! B asked you to stop pinging them, please leave them be.' }],
  keep_as_evidence: ['The pings in #general'],
  escalate: { needed: false, to: '', why: '' },
  needs_age_check: false,
  unclear: ['Whether they talked in DMs too'],
};

test('guidance: ask with a screenshot, see steps, follow up, add to ticket, privacy', async () => {
  const calls = [];
  const claude = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push(JSON.parse(body));
      const structured = body.includes('json_schema');
      const text = !structured ? 'Stay calm, repeat the warning once and mute if it continues.' : body.includes('needs_age_check') ? JSON.stringify(guidanceResult) : JSON.stringify({ summary: 's', checklist: [], missing: [], flags: [], recommendation: 'looks_complete', reason: '', priority: 'normal', suggested_reply: '', self_help_answer: '' });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_details: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise((r) => claude.listen(0, r));

  Object.assign(process.env, {
    DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'fad-')),
    SYSTEM_ADMIN_IDS: '900000000000000000',
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}`,
  });
  delete process.env.STAFF_WEBHOOK_URL;
  const { app } = require('../src/server');
  const { _seal } = require('../src/auth');
  const ai = require('../src/ai');
  const staffMod = require('../src/staff');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const idle = () => ai.enqueue(async () => {});
  const cookie = (id) => `fad_session=${_seal({ id, username: `u${id}`, name: `User ${id}`, avatar: null, member: true, csrf: 'tok', checked: Date.now(), exp: Date.now() + 3600e3 })}`;
  const MOD = '111111111111111111';
  const MOD2 = '333333333333333333';
  const HC = '444444444444444444';
  await staffMod.setRank(MOD, 'moderator', { id: '900000000000000000', name: 'Owner' });
  await staffMod.setRank(MOD2, 'moderator', { id: '900000000000000000', name: 'Owner' });
  await staffMod.setRank(HC, 'high_council', { id: '900000000000000000', name: 'Owner' });
  const mod = cookie(MOD);
  const member = cookie('222222222222222222');
  const get = (url, c) => fetch(base + url, { headers: { cookie: c }, redirect: 'manual' });
  const postForm = (url, c, fields) =>
    fetch(base + url, { method: 'POST', headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: 'tok', ...fields }), redirect: 'manual' });

  try {
    // Members can't use guidance.
    assert.strictEqual((await get('/staff/guidance', member)).status, 403);
    const home = await (await get('/staff/guidance', mod)).text();
    assert.match(home, /Ask Claude/);
    assert.match(home, /href="\/staff\/guidance"/); // nav link

    // A member's ticket to link the guidance to.
    const t = new FormData();
    t.append('_csrf', 'tok');
    t.append('topic', 'Report a member');
    t.append('who', 'memberA');
    t.append('details', 'Someone keeps pinging me after I asked them to stop.');
    const opened = await fetch(`${base}/tickets/new/support`, { method: 'POST', body: t, headers: { cookie: member }, redirect: 'manual' });
    const ref = opened.headers.get('location')?.match(/FAD-[A-Z0-9]{6}/)?.[0];
    assert.ok(ref, 'support ticket opened');

    // Empty request is refused.
    const empty = new FormData();
    empty.append('_csrf', 'tok');
    assert.strictEqual((await fetch(`${base}/staff/guidance`, { method: 'POST', body: empty, headers: { cookie: mod } })).status, 422);

    // Ask with a screenshot.
    const fd = new FormData();
    fd.append('_csrf', 'tok');
    fd.append('situation', 'A keeps pinging B. What do I do?');
    fd.append('ticketRef', ref);
    fd.append('shots', new Blob([PNG], { type: 'image/png' }), 'chat.png');
    const res = await fetch(`${base}/staff/guidance`, { method: 'POST', body: fd, headers: { cookie: mod }, redirect: 'manual' });
    assert.strictEqual(res.status, 303);
    const url = res.headers.get('location');
    const id = url.split('/').pop();
    await idle();

    const sent = calls.find((c) => JSON.stringify(c).includes('needs_age_check'));
    assert.ok(sent, 'guidance request sent to Claude');
    assert.match(sent.system, /Speak in English/); // the real rules are in the prompt
    assert.ok(sent.messages[0].content.some((b) => b.type === 'image'), 'screenshot sent');
    assert.strictEqual(sent.fallbacks, 'default');

    const page = await (await get(url, mod)).text();
    assert.match(page, /4\. Chat Conduct/);
    assert.match(page, /Warn member A in DMs/);
    assert.match(page, /please leave them be/);
    assert.match(page, /Whether they talked in DMs too/);

    // Screenshot is only for staff who can see it.
    const img = page.match(/\/guidance-files\/[^"]+/)[0];
    assert.strictEqual((await get(img, mod)).status, 200);
    assert.strictEqual((await get(img, cookie(MOD2))).status, 404);
    assert.strictEqual((await get(img, cookie(HC))).status, 200);

    // Another moderator can't read it; High Council can.
    assert.strictEqual((await get(url, cookie(MOD2))).status, 404);
    assert.strictEqual((await get(url, cookie(HC))).status, 200);
    assert.doesNotMatch(await (await get('/staff/guidance', cookie(MOD2))).text(), new RegExp(id));

    // Follow-up question.
    await postForm(`${url}/ask`, mod, { question: 'They said it was a joke?' });
    const after = await (await get(url, mod)).text();
    assert.match(after, /repeat the warning once/);
    const follow = calls.at(-1);
    assert.strictEqual(follow.messages.length, 3);

    // Add to the ticket as a staff-only note.
    assert.match(after, /Add steps to/);
    assert.strictEqual((await postForm(`${url}/to-ticket`, mod, {})).status, 303);
    const ticket = await (await get(`/staff/${ref}`, mod)).text();
    assert.match(ticket, /Guidance G-/);
    assert.doesNotMatch(await (await get(`/me/${ref}`, member)).text(), /Guidance G-/);
  } finally {
    server.close();
    claude.close();
  }
});
