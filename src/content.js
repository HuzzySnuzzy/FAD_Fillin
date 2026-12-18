'use strict';
// The site's editable text (FAQ, rules, staff guidelines…). data/site.json, which
// updates never touch, wins over the default content/site.json.

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

let cache = { mtime: 0, file: '', data: null };
function site() {
  const custom = path.join(config.dataDir, 'site.json');
  const file = fs.existsSync(custom) ? custom : path.join(config.root, 'content', 'site.json');
  const mtime = fs.statSync(file).mtimeMs;
  if (cache.file !== file || cache.mtime !== mtime) {
    try {
      cache = { file, mtime, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (err) {
      console.error(`[site] ${file} is not valid JSON (${err.message}); keeping the previous text.`);
      if (!cache.data) cache.data = JSON.parse(fs.readFileSync(path.join(config.root, 'content', 'site.json'), 'utf8'));
    }
  }
  return cache.data;
}

// Discord mentions like <@&123> or <#456> become the names set in site.json "mentions".
function resolveMentions(text) {
  const names = site().mentions || {};
  return String(text ?? '').replace(/<(@&|#|@!?)(\d{15,21})>/g, (m, kind, id) => {
    if (names[id]) return names[id];
    return kind === '#' ? '#channel' : kind === '@&' ? '@role' : '@member';
  });
}

// A rule item is a string, or { text, items } for a nested list.
function itemsText(items, indent) {
  return (items || [])
    .map((it) => (typeof it === 'string' ? `${indent}- ${it}` : `${indent}- ${it.text}\n${itemsText(it.items, `${indent}  `)}`))
    .join('\n');
}

// All rules as plain text, numbered as on the Rules page (for Claude).
function rulesText() {
  return resolveMentions(
    (site().rules || []).map((r, i) => `## ${i + 1}. ${r.title}\n${r.text ? `${r.text}\n` : ''}${itemsText(r.items, '')}`).join('\n\n'),
  );
}

// FAQ entries: { q, a } where a is text or a list of bullet points; { section, intro } starts a group.
function faqText() {
  return resolveMentions(
    (site().faq || [])
      .map((f) => (f.section ? `### ${f.section}${f.intro ? `\n${f.intro}` : ''}` : `Q: ${f.q}\nA: ${Array.isArray(f.a) ? f.a.map((x) => `\n- ${x}`).join('') : f.a}`))
      .join('\n\n'),
  );
}

// The strike ladder, as plain text (for Claude).
function punishmentText() {
  const p = site().punishments;
  if (!p) return '';
  return [p.intro, p.note, ...(p.strikes || []).map((x) => `${x.title}: ${(x.items || []).join(' ')}`)].filter(Boolean).join('\n');
}

// Is this one of FAD's official advertising places? true / false, or null if there's no list or nothing to check.
function officialAdPlace(text) {
  const places = site().adPlaces || [];
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!places.length || !t) return null;
  return places.some((p) => {
    const k = p.toLowerCase().replace(/[^a-z0-9]/g, '');
    return k && (t.includes(k) || (k === 'furaffinity' && /\bfa\b/i.test(text)));
  });
}

module.exports = { site, resolveMentions, rulesText, faqText, punishmentText, officialAdPlace };
