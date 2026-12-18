'use strict';
// Sends a full artist request, checks the staff webhook got it, then has staff ask for more info.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d7e1b40000000049454e44ae426082', 'hex');

test('submit, webhook, staff review, member reply', async () => {
  const hooks = [];
  const hookServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c.toString('latin1')));
    req.on('end', () => {
      hooks.push({ method: req.method, url: req.url, body });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ id: '111' }));
    });
  });
  await new Promise((r) => hookServer.listen(0, r));

  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fad-'));
  process.env.STAFF_WEBHOOK_URL = `http://127.0.0.1:${hookServer.address().port}/api/webhooks/1/abc`;
  process.env.STAFF_USER_IDS = '900';
  const { app } = require('../src/server');
  const { _seal } = require('../src/auth');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  const cookie = (id, extra = {}) =>
    `fad_session=${_seal({ id, username: `u${id}`, name: `User ${id}`, avatar: null, member: true, staff: false, leadership: false, csrf: 'tok', checked: Date.now(), exp: Date.now() + 3600e3, ...extra })}`;
  const member = cookie('100');
  const staff = cookie('900', { staff: true });

  try {
    // Incomplete form: re-rendered with errors, nothing posted.
    const bad = new FormData();
    bad.append('_csrf', 'tok');
    bad.append('platform', 'X / Twitter');
    let res = await fetch(`${base}/forms/artist`, { method: 'POST', body: bad, headers: { cookie: member }, redirect: 'manual' });
    assert.strictEqual(res.status, 422);
    assert.match(await res.text(), /things need/);
    assert.strictEqual(hooks.length, 0);

    // Fake picture is refused even with an image name.
    const fake = new FormData();
    fake.append('_csrf', 'tok');
    fake.append('layers', new Blob(['<script>'], { type: 'image/png' }), 'evil.png');
    res = await fetch(`${base}/forms/artist`, { method: 'POST', body: fake, headers: { cookie: member }, redirect: 'manual' });
    assert.match(await res.text(), /is not a PNG/);

    // Complete form.
    const fd = new FormData();
    fd.append('_csrf', 'tok');
    fd.append('platform', 'X / Twitter');
    fd.append('profileUrl', 'https://x.com/someone');
    fd.append('profileShot', new Blob([PNG], { type: 'image/png' }), 'profile.png');
    fd.append('artwork', new Blob([PNG], { type: 'image/png' }), 'a1.png');
    fd.append('artwork', new Blob([PNG], { type: 'image/png' }), 'a2.png');
    fd.append('layers', new Blob([PNG], { type: 'image/png' }), 'layers.png');
    fd.append('ownArt', 'on');
    res = await fetch(`${base}/forms/artist`, { method: 'POST', body: fd, headers: { cookie: member }, redirect: 'manual' });
    assert.strictEqual(res.status, 303);
    const ref = res.headers.get('location').split('/').pop();
    assert.match(ref, /^FAD-[A-Z0-9]{6}$/);

    assert.strictEqual(hooks.length, 1);
    assert.match(hooks[0].url, /wait=true/);
    assert.match(hooks[0].body, /Verified Artist/);
    assert.match(hooks[0].body, /files\[3\]/);

    // A second open artist request is refused.
    res = await fetch(`${base}/forms/artist`, { method: 'POST', body: fd, headers: { cookie: member }, redirect: 'manual' });
    assert.strictEqual(res.status, 409);

    // Other members can't see it or its pictures; staff can.
    const other = cookie('101');
    assert.strictEqual((await fetch(`${base}/me/${ref}`, { headers: { cookie: other } })).status, 404);
    assert.strictEqual((await fetch(`${base}/staff/${ref}`, { headers: { cookie: other } })).status, 403);
    const page = await (await fetch(`${base}/staff/${ref}`, { headers: { cookie: staff } })).text();
    const pic = page.match(/\/files\/FAD-[A-Z0-9]+\/[^"]+\.png/)[0];
    assert.strictEqual((await fetch(base + pic, { headers: { cookie: other } })).status, 404);
    const picRes = await fetch(base + pic, { headers: { cookie: staff } });
    assert.strictEqual(picRes.headers.get('content-type'), 'image/png');

    // Staff ask for more info: needs a message, then works and edits the webhook message.
    const ask = (note) =>
      fetch(`${base}/staff/${ref}/action`, {
        method: 'POST',
        headers: { cookie: staff, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ _csrf: 'tok', action: 'needs_info', note }),
      });
    assert.strictEqual((await ask('')).status, 422);
    assert.strictEqual((await ask('Please add a couple more examples.')).status, 200);
    assert.ok(hooks.some((h) => h.method === 'PATCH' && h.url.includes('/messages/111')));

    // Member sees the request and adds info.
    const mine = await (await fetch(`${base}/me/${ref}`, { headers: { cookie: member } })).text();
    assert.match(mine, /Please add a couple more examples/);
    const reply = new FormData();
    reply.append('_csrf', 'tok');
    reply.append('note', 'Here you go!');
    reply.append('files', new Blob([PNG], { type: 'image/png' }), 'more.png');
    res = await fetch(`${base}/me/${ref}/reply`, { method: 'POST', body: reply, headers: { cookie: member }, redirect: 'manual' });
    assert.strictEqual(res.status, 303);
    const after = await (await fetch(`${base}/staff/${ref}`, { headers: { cookie: staff } })).text();
    assert.match(after, /Here you go!/);
    assert.match(after, /Waiting for review/);

    // Wrong CSRF token is refused.
    res = await fetch(`${base}/staff/${ref}/action`, {
      method: 'POST',
      headers: { cookie: staff, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: 'nope', action: 'approved' }),
    });
    assert.strictEqual(res.status, 400);
  } finally {
    server.close();
    hookServer.close();
  }
});
