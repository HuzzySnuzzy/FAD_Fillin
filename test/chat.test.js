'use strict';
// Claude answering and chatting in tickets, under the name and personality set on the Settings page.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Claude chats with the member until staff take over, only when certain', async () => {
  const calls = [];
  let respondAnswer = { action: 'reply', certainty: 'certain', message: 'Open an Age verification ticket and staff will check your ID.', asks_member: false, reason: 'FAQ covers it' };
  const claude = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const sent = JSON.parse(body);
      calls.push(sent);
      const isRespond = body.includes('asks_member');
      const text = isRespond
        ? JSON.stringify(respondAnswer)
        : JSON.stringify({ summary: 's', checklist: [], missing: [], flags: [], recommendation: 'needs_staff_judgment', reason: '', priority: 'normal', suggested_reply: '', self_help_answer: '' });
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
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const idle = () => ai.enqueue(async () => {});
  const cookie = (id) => `fad_session=${_seal({ id, username: `u${id}`, name: `User ${id}`, avatar: null, member: true, csrf: 'tok', checked: Date.now(), exp: Date.now() + 3600e3 })}`;
  const owner = cookie('900000000000000000');
  const member = cookie('222222222222222222');
  const get = (url, c) => fetch(base + url, { headers: { cookie: c }, redirect: 'manual' });
  const post = (url, c, fields) =>
    fetch(base + url, { method: 'POST', headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: 'tok', ...fields }), redirect: 'manual' });
  const reply = (ref, note) => {
    const fd = new FormData();
    fd.append('_csrf', 'tok');
    fd.append('note', note);
    return fetch(`${base}/me/${ref}/reply`, { method: 'POST', body: fd, headers: { cookie: member }, redirect: 'manual' });
  };

  try {
    // Only the system admin can change settings.
    assert.strictEqual((await get('/admin/settings', member)).status, 403);
    assert.match(await (await get('/admin/settings', owner)).text(), /Claude chats with members/);
    assert.strictEqual((await post('/admin/settings', owner, { aiChat: 'on', aiName: 'Paws', aiPersonality: 'Bubbly fox who loves puns.' })).status, 303);

    const fd = new FormData();
    fd.append('_csrf', 'tok');
    fd.append('topic', 'A question');
    fd.append('details', 'How do I get the 18+ verified role? I want access to the lewd channels.');
    const opened = await fetch(`${base}/tickets/new/support`, { method: 'POST', body: fd, headers: { cookie: member }, redirect: 'manual' });
    const ref = opened.headers.get('location').match(/FAD-[A-Z0-9]{6}/)[0];
    await idle();

    // Claude answered, under its name, with the personality in the prompt.
    const respondCall = calls.find((c) => JSON.stringify(c).includes('asks_member'));
    assert.match(respondCall.messages[0].content[0].text, /go by the name "Paws"/);
    assert.match(respondCall.messages[0].content[0].text, /Bubbly fox who loves puns/);
    let page = await (await get(`/me/${ref}`, member)).text();
    assert.match(page, /🤖 Paws/);
    assert.match(page, /Open an Age verification ticket/);

    // Not sure: it stays quiet.
    respondAnswer = { action: 'reply', certainty: 'not_certain', message: 'Maybe staff can unban you?', asks_member: false, reason: 'guess' };
    await reply(ref, 'Also, can I get unbanned from the Minecraft server?');
    await idle();
    page = await (await get(`/me/${ref}`, member)).text();
    assert.doesNotMatch(page, /Maybe staff can unban you/);
    const staffPage = await (await get(`/staff/${ref}`, owner)).text();
    assert.match(staffPage, /held it back/);
    assert.match(staffPage, /Maybe staff can unban you/); // staff can still use it

    // Staff claim the ticket: Claude stops talking, even if it would be sure.
    respondAnswer = { action: 'reply', certainty: 'certain', message: 'SHOULD NOT APPEAR', asks_member: false, reason: '' };
    await post(`/staff/${ref}/action`, owner, { action: 'claim' });
    const before = calls.length;
    await reply(ref, 'Hello?');
    await idle();
    assert.doesNotMatch(await (await get(`/me/${ref}`, member)).text(), /SHOULD NOT APPEAR/);
    assert.ok(!calls.slice(before).some((c) => JSON.stringify(c).includes('asks_member')), 'no reply attempt after staff claimed');

    // Turned off: no attempt at all on a new ticket.
    await post('/admin/settings', owner, { aiName: 'Paws' });
    const fd2 = new FormData();
    fd2.append('_csrf', 'tok');
    fd2.append('server', 'Java');
    const n = calls.length;
    const t2 = new FormData();
    t2.append('_csrf', 'tok');
    t2.append('topic', 'Something else');
    t2.append('details', 'Another question that is long enough to pass.');
    // one open ticket per type: close the first one
    await fetch(`${base}/me/${ref}/close`, { method: 'POST', body: new URLSearchParams({ _csrf: 'tok' }), headers: { cookie: member, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
    await fetch(`${base}/tickets/new/support`, { method: 'POST', body: t2, headers: { cookie: member }, redirect: 'manual' });
    await idle();
    assert.ok(!calls.slice(n).some((c) => JSON.stringify(c).includes('asks_member')), 'chat off: no reply attempt');
  } finally {
    server.close();
    claude.close();
  }
});
