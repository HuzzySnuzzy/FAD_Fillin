'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { byId, validate } = require('../src/forms');

const img = (n) => Array.from({ length: n }, () => ({}));

test('artist ticket asks for everything staff need', () => {
  const form = byId('artist');
  const { errors } = validate(form, { platform: 'X / Twitter', profileUrl: 'x.com/me', ownArt: 'on' }, { artwork: img(1) });
  assert.ok(errors.profileShot, 'needs a logged-in profile screenshot');
  assert.ok(errors.layers, 'needs a layers screenshot');
  assert.match(errors.artwork, /at least 2/);
});

test('artist form passes when complete and normalises the link', () => {
  const form = byId('artist');
  const { errors, clean } = validate(
    form,
    { platform: 'X / Twitter', profileUrl: 'x.com/me', ownArt: 'on' },
    { profileShot: img(1), artwork: img(2), layers: img(1) },
  );
  assert.deepStrictEqual(errors, {});
  assert.strictEqual(clean.profileUrl, 'https://x.com/me');
});

test('entry form needs the inviter only when invited by a friend', () => {
  const form = byId('entry');
  const base = { age: '36', about: 'A friendly fun person who enjoys meeting people and drawing.', rules: 'on' };
  assert.ok(validate(form, { ...base, foundVia: 'Invited by a friend' }, {}).errors.invitedBy);
  assert.ok(validate(form, { ...base, foundVia: 'A Discord server list' }, {}).errors.foundDetails, 'must say which list');
  const disboard = validate(form, { ...base, foundVia: 'A Discord server list', foundDetails: 'Disboard', invitedBy: 'ignored' }, {});
  assert.deepStrictEqual(disboard.errors, {});
  assert.strictEqual(disboard.clean.invitedBy, undefined);
});

test('entry form rejects under 18 and made-up options', () => {
  const form = byId('entry');
  const { errors } = validate(form, { foundVia: 'Hacked', age: '17', about: 'x', rules: '' }, {});
  assert.ok(errors.foundVia && errors.age && errors.about && errors.rules);
});

test('minecraft usernames are checked', () => {
  const form = byId('minecraft');
  const ok = { edition: 'Java', topic: 'Bug', details: 'The nether portal at spawn is broken again.' };
  assert.ok(validate(form, { ...ok, mcName: 'bad name!' }, {}).errors.mcName);
  assert.deepStrictEqual(validate(form, { ...ok, mcName: 'Steve_01' }, {}).errors, {});
});

test('join requests: official advertising places are recognised', () => {
  const { officialAdPlace } = require('../src/content');
  for (const t of ['Disboard', 'disboard.org', 'Discord.me', 'Discardia', 'FurAffinity', 'saw it on FA', 'e621', 'F-List']) assert.strictEqual(officialAdPlace(t), true, t);
  for (const t of ['TikTok', 'Reddit', 'Twitter']) assert.strictEqual(officialAdPlace(t), false, t);
});
