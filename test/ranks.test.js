'use strict';
// The system admin gives ranks on the website; each rank only gets its permissions.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d7e1b40000000049454e44ae426082', 'hex');

test('system admin manages ranks; trainees cannot decide or see ID tickets', async () => {
  Object.assign(process.env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'fad-')), SYSTEM_ADMIN_IDS: '309330473857974275' });
  for (const k of ['ANTHROPIC_API_KEY', 'STAFF_WEBHOOK_URL']) delete process.env[k];
  const { app } = require('../src/server');
  const { _seal } = require('../src/auth');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookie = (id) =>
    `fad_session=${_seal({ id, username: `u${id}`, name: `User ${id}`, avatar: null, member: true, csrf: 'tok', checked: Date.now(), exp: Date.now() + 3600e3 })}`;
  const owner = cookie('309330473857974275');
  const TRAINEE = '111111111111111111';
  const trainee = cookie(TRAINEE);
  const member = cookie('222222222222222222');
  const get = (url, c) => fetch(base + url, { headers: { cookie: c } });
  const post = (url, c, fields) =>
    fetch(base + url, { method: 'POST', headers: { cookie: c, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: 'tok', ...fields }), redirect: 'manual' });

  try {
    // Only the system admin sees the rank page; trainees-to-be are not staff yet.
    assert.strictEqual((await get('/admin/staff', owner)).status, 200);
    assert.strictEqual((await get('/admin/staff', member)).status, 403);
    assert.strictEqual((await get('/staff', trainee)).status, 403);
    assert.strictEqual((await post('/admin/staff', member, { id: TRAINEE, rank: 'admin' })).status, 403);

    // Bad IDs and the system admin itself are refused.
    assert.match(await (await post('/admin/staff', owner, { id: 'abc', rank: 'trainee' })).text(), /not a Discord user ID/);
    assert.match(await (await post('/admin/staff', owner, { id: '309330473857974275', rank: 'trainee' })).text(), /System admins are set/);

    // Make them a trainee.
    assert.match(await (await post('/admin/staff', owner, { id: `<@${TRAINEE}>`, rank: 'trainee' })).text(), /is now Trainee/);
    assert.strictEqual((await get('/staff', trainee)).status, 200);

    // A member opens an artist ticket and an age ticket.
    const open = async (type, fields) => {
      const fd = new FormData();
      fd.append('_csrf', 'tok');
      for (const [k, v] of fields) fd.append(k, ...(Array.isArray(v) ? v : [v]));
      const res = await fetch(`${base}/tickets/new/${type}`, { method: 'POST', body: fd, headers: { cookie: member }, redirect: 'manual' });
      return res.headers.get('location').match(/FAD-[A-Z0-9]{6}/)[0];
    };
    const pic = (n) => [new Blob([PNG], { type: 'image/png' }), n];
    const art = await open('artist', [['platform', 'Bluesky'], ['profileUrl', 'bsky.app/x'], ['profileShot', pic('p.png')], ['artwork', pic('a.png')], ['artwork', pic('b.png')], ['layers', pic('l.png')], ['ownArt', 'on']]);
    const age = await open('age', [['idPhoto', pic('i.png')], ['selfie', pic('s.png')], ['consent', 'on']]);

    // Trainee: can reply and note, not approve; can't see the age ticket.
    const page = await (await get(`/staff/${art}`, trainee)).text();
    assert.doesNotMatch(page, /value="approved"/);
    assert.strictEqual((await post(`/staff/${art}/action`, trainee, { action: 'approved' })).status, 403);
    assert.strictEqual((await post(`/staff/${art}/action`, trainee, { action: 'note', note: 'Looks good to me' })).status, 200);
    assert.strictEqual((await get(`/staff/${age}`, trainee)).status, 404);
    assert.doesNotMatch(await (await get('/staff', trainee)).text(), new RegExp(age));

    // Promote to moderator: now they can approve and see age tickets, not leadership.
    await post('/admin/staff', owner, { id: TRAINEE, rank: 'moderator' });
    assert.strictEqual((await post(`/staff/${art}/action`, trainee, { action: 'approved' })).status, 200);
    assert.strictEqual((await get(`/staff/${age}`, trainee)).status, 200);
    // The member sees who answered, with their rank.
    assert.match(await (await get(`/me/${art}`, member)).text(), /User 111111111111111111 \(Moderator\)/);

    // Remove from staff: access is gone at once.
    await post('/admin/staff', owner, { id: TRAINEE, rank: 'none' });
    assert.strictEqual((await get('/staff', trainee)).status, 403);
    const admin = await (await get('/admin/staff', owner)).text();
    assert.match(admin, /Moderator → not staff/);
  } finally {
    server.close();
  }
});
