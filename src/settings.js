'use strict';
// Website settings the system admin can change on the Settings page (data/settings.json).
// Until someone changes a setting, its value comes from the server's Startup variables.

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const FILE = path.join(config.dataDir, 'settings.json');

// Each setting: its default (from the Startup variables), and the text shown on the Settings page.
const DEFS = {
  aiAnswerObvious: {
    default: () => config.ai.autoAnswer,
    title: 'Claude answers obvious questions',
    help: 'When a ticket asks something the FAQ, the rules or the ticket itself answers, and Claude is 100% sure of the answer, it replies right away. If it isn\u2019t sure, it stays quiet and leaves it to staff.',
  },
  aiChat: {
    default: () => config.ai.chat,
    title: 'Claude chats with members in tickets',
    help: 'Claude may also talk with the member until a staff member takes over: answer follow-up questions, ask for details or evidence staff will need, and explain what happens next. It still only says what it is sure of, never approves, denies or promises anything, and stops as soon as a staff member claims or replies to the ticket.',
  },
  aiAutoAsk: {
    default: () => config.ai.autoAskMissing,
    title: 'Claude asks for missing info',
    help: 'If a required thing is clearly missing (for example the layers screenshot), Claude asks the member for it right away, so the ticket is complete when staff open it.',
  },
  aiName: {
    type: 'text',
    max: 32,
    default: () => 'Claude',
    title: 'Name',
    help: 'What members see Claude called in their tickets, for example "Paws". Its messages are always marked as automatic, so pick a name that isn\u2019t a real staff member\u2019s.',
  },
  aiPersonality: {
    type: 'textarea',
    max: 600,
    default: () => '',
    title: 'Personality',
    help: 'How it talks: a few traits, for example "Bubbly fox, loves puns, uses the odd 🐾, but stays to the point." The safety rules always come first, so it stays honest and never promises outcomes.',
  },
  aiLeadership: {
    default: () => config.ai.leadership,
    title: 'Claude reads leadership tickets',
    help: 'Off: leadership tickets are never sent to Claude. Age verification tickets are never sent to Claude, whatever this says.',
  },
};

let saved = {};
try {
  saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch (err) {
  if (err.code !== 'ENOENT') console.error(`[settings] Could not read settings.json: ${err.message}`);
}

const isText = (key) => DEFS[key].type === 'text' || DEFS[key].type === 'textarea';
const clean = (key, v) => {
  if (!isText(key)) return Boolean(v);
  const text = String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, DEFS[key].max);
  return DEFS[key].type === 'text' ? text.replace(/\s+/g, ' ') : text;
};
function get(key) {
  const v = key in (saved.values || {}) ? saved.values[key] : DEFS[key].default();
  const out = clean(key, v);
  return isText(key) && !out ? clean(key, DEFS[key].default()) : out;
}

function setAll(values, by) {
  saved = { values: Object.fromEntries(Object.keys(DEFS).map((k) => [k, clean(k, values[k])])), by: by.name, byId: by.id, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(saved, null, 2));
  fs.renameSync(`${FILE}.tmp`, FILE);
  console.log(`[settings] ${by.name} changed settings: ${Object.entries(saved.values).filter(([k]) => !isText(k)).map(([k, v]) => `${k}=${v}`).join(', ')}, name=${saved.values.aiName}`);
}

const list = () => Object.entries(DEFS).map(([key, d]) => ({ key, type: d.type || 'bool', max: d.max, title: d.title, help: d.help, value: get(key) }));
const aiName = () => get('aiName') || 'Claude';
const lastChange = () => (saved.at ? { by: saved.by, at: saved.at } : null);

module.exports = { get, setAll, list, lastChange, aiName, DEFS };
