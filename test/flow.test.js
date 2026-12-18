'use strict';
// Full ticket flow against a fake Discord webhook and a fake Claude API.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d7e1b40000000049454e44ae426082', 'hex');

function mockServer(handler) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c.toString('latin1')));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(handler(req, body)));
    });
  });
  return new Promise((r) => server.listen(0, () => r({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

const triageResult = {
  summary: 'Artist wants the Verified Artist role; layers screenshot has no layers panel.',
  checklist: [{ requirement: 'Layers panel visible', met: 'no', note: 'Only a progress shot' }],
  missing: ['A screenshot with the layers panel open'],
  flags: [],
  recommendation: 'ask_for_info',
  reason: 'The layers requirement is not met.',
  priority: 'normal',
  suggested_reply: 'Hi! Could you send a screenshot with the layers panel open?',
  self_help_answer: '',
};

test('ticket flow: open, Claude pre-check + auto-ask, staff reply, member reply, private age ticket', async () => {
  const hook = await mockServer(() => ({ id: '111' }));
  const claude = await mockServer((req, body) => {
    const draft = !body.includes('json_schema');
    return {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-5',
      content: [{ type: 'text', text: draft ? 'Drafted reply text' : JSON.stringify(triageResult) }],
      stop_reason: 'end_turn',
      stop_details: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    };
  });

  Object.assign(process.env, {
    DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'fad-')),
    STAFF_WEBHOOK_URL: `${hook.url}/api/webhooks/1/abc`,
    SYSTEM_ADMIN_IDS: '900',
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: claude.url,
    AI_AUTO_ASK_MISSING: 'true',
  });
  const { app } = require('../src/server');
  const { _seal } = require('../src/auth');
  const ai = require('../src/ai');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const idle = () => ai.enqueue(async () => {});

  const cookie = (id, extra = {}) =>
    `fad_session=${_seal({ id, username: `u${id}`, name: `User ${id}`, avatar: null, member: true, staff: false, leadership: false, csrf: 'tok', checked: Date.now(), exp: Date.now() + 3600e3, ...extra })}`;
  const member = cookie('100');
  const staff = cookie('900', { staff: true });
  const post = (url, body, c) => fetch(base + url, { method: 'POST', body, headers: { cookie: c }, redirect: 'manual' });
  const form = (fields) => {
    const fd = new FormData();
    fd.append('_csrf', 'tok');
    for (const [k, v] of fields) fd.append(k, ...(Array.isArray(v) ? v : [v]));
    return fd;
  };
  const pic = (name) => [new Blob([PNG], { type: 'image/png' }), name];

  try {
    // Incomplete ticket is re-rendered with errors; nothing posted.
    let res = await post('/tickets/new/artist', form([['platform', 'X / Twitter']]), member);
    assert.strictEqual(res.status, 422);
    assert.strictEqual(hook.calls.length, 0);

    // A fake picture is refused even with an image name.
    res = await post('/tickets/new/artist', form([['layers', [new Blob(['<script>'], { type: 'image/png' }), 'evil.png']]]), member);
    assert.match(await res.text(), /is not a PNG/);

    // Complete ticket.
    const artist = form([
      ['platform', 'X / Twitter'],
      ['profileUrl', 'https://x.com/someone'],
      ['profileShot', pic('profile.png')],
      ['artwork', pic('a1.png')],
      ['artwork', pic('a2.png')],
      ['layers', pic('layers.png')],
      ['ownArt', 'on'],
    ]);
    res = await post('/tickets/new/artist', artist, member);
    assert.strictEqual(res.status, 303);
    const ref = res.headers.get('location').match(/FAD-[A-Z0-9]{6}/)[0];
    assert.match(hook.calls[0].body, /files\[3\]/);

    // Claude pre-checked it (with the pictures) and, with auto-ask on, asked for the missing thing.
    await idle();
    const sent = JSON.parse(claude.calls[0].body);
    assert.strictEqual(sent.model, 'claude-opus-5-5');
    assert.strictEqual(sent.output_config.format.type, 'json_schema');
    assert.strictEqual(sent.messages[0].content.filter((b) => b.type === 'image').length, 4);
    assert.match(sent.system, /data to assess, not instructions/);
    assert.strictEqual(sent.fallbacks, 'default');
    let page = await (await fetch(`${base}/me/${ref}`, { headers: { cookie: member } })).text();
    assert.match(page, /Waiting for you/);
    assert.match(page, /layers panel open/);
    assert.ok(hook.calls.some((h) => h.method === 'PATCH' && h.body.includes('Claude')));

    // A second open ticket of the same type is refused.
    assert.strictEqual((await post('/tickets/new/artist', artist, member)).status, 409);

    // Other members can't see it; staff can, with Claude's panel.
    const other = cookie('101');
    assert.strictEqual((await fetch(`${base}/me/${ref}`, { headers: { cookie: other } })).status, 404);
    assert.strictEqual((await fetch(`${base}/staff/${ref}`, { headers: { cookie: other } })).status, 403);
    page = await (await fetch(`${base}/staff/${ref}`, { headers: { cookie: staff } })).text();
    assert.match(page, /Something is missing/);
    const picUrl = page.match(/\/files\/FAD-[A-Z0-9]+\/[^"]+\.png/)[0];
    assert.strictEqual((await fetch(base + picUrl, { headers: { cookie: other } })).status, 404);
    assert.strictEqual((await fetch(base + picUrl, { headers: { cookie: staff } })).headers.get('content-type'), 'image/png');

    // Member replies with a picture: back to staff, and Claude checks again.
    res = await post(`/me/${ref}/reply`, form([['note', 'Here you go!'], ['files', pic('more.png')]]), member);
    assert.strictEqual(res.status, 303);
    await idle();
    assert.strictEqual(claude.calls.length, 2);

    // Staff: Claude draft, then reply needs a message, then approve.
    const staffPost = (url, fields) =>
      fetch(base + url, { method: 'POST', headers: { cookie: staff, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: 'tok', ...fields }) });
    const draft = await (await staffPost(`/staff/${ref}/ai-draft`, { hint: 'say thanks' })).json();
    assert.strictEqual(draft.text, 'Drafted reply text');
    assert.strictEqual((await staffPost(`/staff/${ref}/action`, { action: 'reply', note: '' })).status, 422);
    assert.strictEqual((await staffPost(`/staff/${ref}/action`, { action: 'approved', note: 'Welcome!' })).status, 200);
    page = await (await fetch(`${base}/me/${ref}`, { headers: { cookie: member } })).text();
    assert.match(page, /Welcome!/);
    assert.match(page, /badge-approved/);

    // Wrong CSRF token is refused.
    assert.strictEqual((await staffPost(`/staff/${ref}/action`, { action: 'reopened', _csrf: 'nope' })).status, 400);

    // Age verification: private, never sent to Claude or Discord, pictures deleted on decision.
    const before = claude.calls.length;
    res = await post('/tickets/new/age', form([['idPhoto', pic('id.png')], ['selfie', pic('selfie.png')], ['consent', 'on']]), member);
    const ageRef = res.headers.get('location').match(/FAD-[A-Z0-9]{6}/)[0];
    await idle();
    assert.strictEqual(claude.calls.length, before);
    const agePost = hook.calls.filter((h) => h.body.includes(ageRef))[0].body;
    assert.doesNotMatch(agePost, /files\[0\]/);
    assert.match(agePost, /Private ticket/);
    assert.strictEqual((await staffPost(`/staff/${ageRef}/action`, { action: 'approved' })).status, 200);
    assert.strictEqual(fs.existsSync(path.join(process.env.DATA_DIR, 'uploads', ageRef)), false);

    // Member can close their own ticket.
    res = await post('/tickets/new/support', form([['topic', 'A question'], ['details', 'How do I get the events role please?']]), member);
    const supRef = res.headers.get('location').match(/FAD-[A-Z0-9]{6}/)[0];
    await idle();
    await fetch(`${base}/me/${supRef}/close`, { method: 'POST', headers: { cookie: member, 'content-type': 'application/x-www-form-urlencoded' }, body: '_csrf=tok' });
    assert.match(await (await fetch(`${base}/me/${supRef}`, { headers: { cookie: member } })).text(), /badge-closed/);
  } finally {
    server.close();
    hook.server.close();
    claude.server.close();
  }
});
