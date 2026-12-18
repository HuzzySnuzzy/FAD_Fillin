'use strict';
// Server-rendered HTML pages. Every value from users goes through esc().

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { forms, isShown } = require('./forms');
const { avatarUrl, STATUS_TEXT } = require('./discord');
const ai = require('./ai');
const staffRanks = require('./staff');

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// **bold** and [text](https://link or /path), nothing else.
function md(text) {
  return esc(resolveMentions(text))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]*)\)/g, (_, label, url) => {
      const external = url.startsWith('http');
      return `<a href="${url}"${external ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
    });
}

const { site, resolveMentions, officialAdPlace } = require('./content');

// The emblem (paw) and the tag (FAD wordmark). Files in data/branding/ win over the built-in ones.
function brandFile(names, fallback) {
  for (const name of names) {
    if (fs.existsSync(path.join(config.dataDir, 'branding', name))) return `/branding/${name}`;
  }
  return fallback;
}
const logoSrc = () => brandFile(['emblem.png', 'emblem.webp', 'emblem.svg'], '/img/emblem.png');
const tagSrc = () => brandFile(['tag.png', 'tag.webp', 'tag.svg'], '/img/tag.png');

const fmtDate = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';

function statusBadge(status) {
  return `<span class="badge badge-${esc(status)}">${esc(STATUS_TEXT[status] || status)}</span>`;
}

function layout({ title, user, body, active = '', description }) {
  const s = site();
  const nav = [
    ['/', 'Home'],
    ['/tickets', 'Tickets'],
    ['/rules', 'Rules'],
    ['/faq', 'FAQ'],
    ['/support-us', 'Support us'],
  ];
  if (user) nav.splice(2, 0, ['/me', 'My tickets']);
  const navHtml = nav
    .map(([href, label]) => `<a href="${href}"${active === href ? ' class="active" aria-current="page"' : ''}>${label}</a>`)
    .join('');
  const staffNav = user && user.staff
    ? [['/staff', 'Dashboard'], ['/staff/queue', 'Queue'], ...(ai.enabled() ? [['/staff/guidance', 'Guidance']] : []), ...(user.sysadmin ? [['/admin/staff', 'Ranks'], ['/admin/settings', 'Settings']] : [])]
    : [];
  const staffBar = staffNav.length
    ? `<div class="staffbar"><span class="sb-label">// staff</span><nav aria-label="Staff">${staffNav
        .map(([href, label]) => `<a href="${href}"${active === href ? ' class="active" aria-current="page"' : ''}>${label}</a>`)
        .join('')}</nav><span class="badge rank-${esc(user.rank)}">${esc(staffRanks.rankLabel(user.rank))}</span></div>`
    : '';
  const userHtml = user
    ? `<a class="me" href="/me" title="My tickets"><img src="${esc(avatarUrl(user, 64))}" alt="" width="28" height="28"><span>${esc(user.name)}</span></a>
       <a class="logout" href="/logout">Log out</a>`
    : config.loginEnabled
      ? `<a class="btn btn-ghost btn-sm" href="/login">Log in with Discord</a>`
      : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title ? `${title} · ${s.name}` : s.name)}</title>
<meta name="description" content="${esc(description || s.tagline)}">
<meta property="og:title" content="${esc(title || s.name)}">
<meta property="og:description" content="${esc(description || s.tagline)}">
<meta name="theme-color" content="#a020f0">
<link rel="icon" href="${brandFile(['favicon.png'], '/img/favicon.png')}">
<link rel="stylesheet" href="/css/site.css">
<script src="/js/site.js" defer></script>
</head>
<body>
<header class="topbar">
  <a class="brand" href="${user && user.staff ? '/staff' : '/'}" aria-label="${esc(s.name)} home"><img class="brand-tag" src="${tagSrc()}" alt="${esc(s.short || 'FAD')}" width="80" height="40"></a>
  <button class="nav-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav id="nav">${navHtml}</nav>
  <div class="account">${userHtml}</div>
</header>
${staffBar}
<main>
${body}
</main>
<footer class="footer">
  <div class="stripe" aria-hidden="true"></div>
  <p>${(s.footerLinks || []).map((l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`).join(' · ')}${s.footerLinks && s.footerLinks.length ? ' · ' : ''}© ${new Date().getUTCFullYear()} ${esc(s.name)}</p>
</footer>
</body>
</html>`;
}

// ---------- Public pages ----------

function home(user) {
  const s = site();
  const cards = forms
    .filter((f) => f.audience !== 'staff')
    .slice(0, 3)
    .map((f) => ticketCard(f))
    .join('');
  return layout({
    user,
    active: '/',
    body: `
<section class="hero">
  <div class="glow" aria-hidden="true"></div>
  <img class="hero-tag" src="${tagSrc()}" alt="${esc(s.name)}" width="900" height="452">
  <h1 class="hero-title"><span>Furries</span> <span>After</span> <span>Dark</span></h1>
  <p class="lead">${md(s.tagline)}</p>
  <div class="cta">
    <a class="btn btn-primary" href="${esc(config.discord.inviteUrl)}" target="_blank" rel="noopener">Join us on Discord</a>
    ${config.loginEnabled ? '<a class="btn btn-ghost" href="/login">Log in with Discord</a>' : '<a class="btn btn-ghost" href="/tickets">Open a ticket</a>'}
  </div>
  <p class="age-note">18+ only</p>
</section>
<section class="section highlights">
  ${(s.highlights || []).map((h, i) => `<div class="card card-${ACCENTS[i % 3]} highlight"><p class="kicker">0${i + 1}</p><h2>${esc(h.title)}</h2><p>${md(h.text)}</p></div>`).join('')}
</section>
<section class="section">
  <p class="kicker center">tickets</p>
  <h2 class="section-title">Sorted in one go</h2>
  <p class="section-lead">Open a ticket right here. Every ticket type asks for what staff need up front, so there's no back-and-forth.</p>
  <div class="cards">${cards}</div>
  <p class="center"><a href="/tickets">All ticket types →</a></p>
</section>`,
  });
}

const ACCENTS = ['cyan', 'yellow', 'magenta'];

function ticketCard(f) {
  return `<a class="card card-${f.color}" href="/tickets/new/${f.id}"><h3>${f.sensitive ? '🔒 ' : ''}${esc(f.title)}</h3><p>${esc(f.blurb)}</p><span class="more">Open a ticket →</span></a>`;
}

// The home page for someone who is logged in: their tickets and what they can do.
function memberHome(user, subs) {
  const s = site();
  const open = subs.filter((x) => ['pending', 'needs_info'].includes(x.status));
  const waiting = open.filter((x) => x.status === 'needs_info');
  const recent = subs.filter((x) => !open.includes(x)).slice(0, 3);
  const row = (x) =>
    `<li><a href="/me/${esc(x.ref)}"><span><strong>${esc(formTitle(x.formId))}</strong> <code>${esc(x.ref)}</code></span>${memberStatus(x.status)}</a></li>`;
  const ticketsBox = `<div class="card card-cyan box">
<p class="kicker">your tickets</p>
${waiting.length ? `<div class="alert info">Staff are waiting for your answer on ${waiting.length === 1 ? 'a ticket' : `${waiting.length} tickets`}.</div>` : ''}
${open.length ? `<ul class="ticket-rows">${open.map(row).join('')}</ul>` : '<p class="muted">No open tickets. Need something? Pick a ticket type below.</p>'}
${recent.length ? `<p class="small muted">Earlier</p><ul class="ticket-rows dim">${recent.map(row).join('')}</ul>` : ''}
<a class="more" href="/me">All my tickets →</a></div>`;
  const quick = [
    ['magenta', '/rules', 'Rules', 'What is and isn\u2019t okay, and the strike system.'],
    ['yellow', '/faq', 'FAQ', 'Roles, age verification, reporting someone.'],
    ['cyan', config.discord.inviteUrl, 'Discord', 'Jump back into the server.'],
  ]
    .map(([c, href, t, d]) => `<a class="card card-${c} mini" href="${esc(href)}"${href.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}><h3>${t}</h3><p>${esc(d)}</p></a>`)
    .join('');
  return layout({
    user,
    active: '/',
    body: `<section class="page wide">
<div class="welcome"><img src="${esc(avatarUrl(user, 128))}" alt="" width="64" height="64"><div><p class="kicker">welcome back</p><h1 class="plain">Hey ${esc(user.name)}!</h1></div></div>
${config.discord.guildId && user.member === false ? `<div class="alert info">You're not in the ${esc(s.name)} Discord yet. <a href="${esc(config.discord.inviteUrl)}" target="_blank" rel="noopener">Join first</a>, then come back.</div>` : ''}
<div class="dash-grid">${ticketsBox}<div class="quick">${quick}</div></div>
<p class="kicker">open a ticket</p>
<div class="cards">${forms.filter((f) => f.audience !== 'staff').map(ticketCard).join('')}</div>
</section>`,
  });
}

function faq(user) {
  const s = site();
  return layout({
    user,
    title: 'FAQ',
    active: '/faq',
    body: `<section class="page"><h1>Frequently asked questions</h1>
    <div class="faq">${(s.faq || [])
      .map((f) =>
        f.section
          ? `<h2 class="faq-section"><span class="kicker">faq</span>${esc(f.section)}</h2>${paras(f.intro)}`
          : `<details><summary>${esc(f.q)}</summary>${Array.isArray(f.a) ? `<ul>${f.a.map((x) => `<li>${md(x)}</li>`).join('')}</ul>` : `<p>${md(f.a)}</p>`}</details>`,
      )
      .join('')}</div></section>`,
  });
}

const paras = (text) => (text ? String(text).split(/\n\s*\n/).map((x) => `<p class="muted">${md(x)}</p>`).join('') : '');

function punishmentHtml(p) {
  if (!p || !p.strikes) return '';
  return `<h2 id="punishments">${esc(p.title || 'Punishment system')}</h2>${paras(p.intro)}${paras(p.note)}
<div class="strikes">${p.strikes
    .map((x, i) => `<div class="card card-${['cyan', 'yellow', 'magenta', 'red'][i] || 'magenta'} strike"><span class="strike-n">${i + 1}</span><div><h3>${esc(x.title)}</h3><ul>${(x.items || []).map((it) => `<li>${md(it)}</li>`).join('')}</ul></div></div>`)
    .join('')}</div>`;
}

function rules(user) {
  const s = site();
  return layout({
    user,
    title: 'Rules',
    active: '/rules',
    body: `<section class="page"><h1>Rules</h1>${s.rulesIntro ? `<p class="muted">${md(s.rulesIntro)}</p>` : ''}
    <ol class="rules">${(s.rules || []).map((r) => `<li><h3>${md(r.title)}</h3>${r.text ? `<p>${md(r.text)}</p>` : ''}${ruleItems(r.items)}</li>`).join('')}</ol>
    ${punishmentHtml(s.punishments)}</section>`,
  });
}

function ruleItems(items) {
  if (!items || !items.length) return '';
  return `<ul>${items.map((it) => (typeof it === 'string' ? `<li>${md(it)}</li>` : `<li>${md(it.text)}${ruleItems(it.items)}</li>`)).join('')}</ul>`;
}

function supportUs(user) {
  const s = site();
  return layout({
    user,
    title: 'Support us',
    active: '/support-us',
    body: `<section class="page"><h1>Support us</h1><p class="lead">${md(s.supportIntro || '')}</p>
    <div class="cards">${(s.support || [])
      .map(
        (x, i) => `<div class="card card-${['cyan', 'magenta', 'yellow'][i % 3]}"><h3>${esc(x.title)}</h3><p>${md(x.text)}</p>${
          x.url && x.button ? `<a class="btn btn-primary btn-sm" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.button)}</a>` : ''
        }</div>`,
      )
      .join('')}</div></section>`,
  });
}

function privacy(user) {
  const s = site();
  return layout({
    user,
    title: 'Privacy',
    body: `<section class="page prose"><h1>Privacy on this website</h1>
<p>This page covers the ${esc(s.name)} website and its forms. The Discord server and its bots have their own policies.</p>
<h2>What we store</h2>
<ul>
<li>When you log in with Discord: your Discord user ID, username, display name and avatar, and whether you have staff roles in the server. We never see your Discord password or email.</li>
<li>What you write in a ticket, and the pictures you upload.</li>
<li>One encrypted login cookie, which expires after 7 days or when you log out.</li>
</ul>
<h2>Who sees it</h2>
<p>Only the ${esc(s.name)} staff team, or for leadership tickets only the leadership team. A summary of new tickets is posted in a private staff channel on Discord (for age verification only a link, never the pictures).</p>
${ai.enabled() ? `<h2>Claude</h2><p>To help our volunteer staff, tickets (except age verification${config.ai.leadership ? '' : ' and leadership tickets'}) are pre-checked by Claude, an AI made by Anthropic, through Anthropic's API. Claude checks that a ticket has what staff need and drafts replies${require('./settings').get('aiChat') || require('./settings').get('aiAnswerObvious') ? ', and may answer you directly in your ticket until a staff member takes over (those messages are marked as automatic)' : ''}. It never approves or denies anything: staff decide. Staff can also show Claude screenshots of a situation in the server to get advice on applying our rules; those screenshots are deleted after ${config.retentionDays} days.</p>` : ''}
<h2>How long</h2>
<p>Age verification pictures are deleted the moment staff approve or deny the ticket, or you close it. Other pictures are deleted ${config.retentionDays > 0 ? `${config.retentionDays} days` : 'some time'} after the ticket is finished. Ask staff in a ticket if you want your answers deleted sooner.</p>
<h2>What we don't do</h2>
<p>No ads, no trackers, no analytics, no selling data.</p></section>`,
  });
}

// ---------- Tickets ----------

function ticketsHub(user) {
  return layout({
    user,
    title: 'Tickets',
    active: '/tickets',
    body: `<section class="page"><h1>Open a ticket</h1>
<p class="lead">Pick what you need. Each ticket type asks for everything staff need at once, so it gets sorted in one go instead of over a few days.</p>
<ol class="how">
  <li><strong>Log in with Discord</strong> so staff know who you are.</li>
  <li><strong>Fill in the ticket.</strong> Staff get it right away.</li>
  <li><strong>Follow it under <a href="/me">My tickets</a>.</strong> You can chat with staff there${
    config.discord.botToken && config.discord.dmOnUpdate ? ", and you'll get a Discord DM when they reply" : ''
  }.</li>
</ol>
<div class="cards">${forms.map(ticketCard).join('')}</div></section>`,
  });
}

function fieldHtml(field, values, errors) {
  const id = `f-${field.name}`;
  const err = errors[field.name];
  const val = values[field.name] ?? '';
  const req = field.required ? ' required' : '';
  const hidden = isShown(field, values) ? '' : ' hidden';
  const showIf = field.showIf ? ` data-show-field="${esc(field.showIf.field)}" data-show-in="${esc(JSON.stringify(field.showIf.in))}"` : '';
  const help = field.help ? `<p class="help" id="${id}-help">${esc(field.help)}</p>` : '';
  const describedBy = field.help ? ` aria-describedby="${id}-help"` : '';
  const errHtml = err ? `<p class="error" role="alert">${esc(err)}</p>` : '';
  const star = field.required ? ' <span class="req" aria-label="required">*</span>' : ' <span class="opt">(optional)</span>';
  let input;
  switch (field.type) {
    case 'textarea':
      input = `<textarea id="${id}" name="${field.name}" rows="5"${field.max ? ` maxlength="${field.max}"` : ''}${field.min ? ` data-min="${field.min}"` : ''}${req}${describedBy}>${esc(val)}</textarea>${
        field.max ? `<p class="counter" data-for="${id}"></p>` : ''
      }`;
      break;
    case 'select':
      input = `<select id="${id}" name="${field.name}"${req}${describedBy}><option value="">Choose…</option>${field.options
        .map((o) => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`)
        .join('')}</select>`;
      break;
    case 'checkbox':
      return `<div class="field field-check${err ? ' has-error' : ''}"${showIf}${hidden}><label><input type="checkbox" name="${field.name}"${
        val === true || val === 'on' ? ' checked' : ''
      }${req}> ${esc(field.label)}</label>${errHtml}</div>`;
    case 'file': {
      const max = field.maxFiles || 1;
      const min = field.minFiles || (field.required ? 1 : 0);
      input = `<div class="drop" data-max="${max}" data-min="${min}">
  <input type="file" id="${id}" name="${field.name}" accept="image/png,image/jpeg,image/webp,image/gif"${max > 1 ? ' multiple' : ''}${describedBy}>
  <p class="drop-text">Drop ${max > 1 ? `up to ${max} pictures` : 'a picture'} here or <u>browse</u>${min > 1 ? ` (at least ${min})` : ''}. You can also paste with Ctrl+V. PNG, JPG, WebP or GIF, up to ${config.maxUploadMb} MB each.</p>
  <div class="previews"></div>
</div>`;
      break;
    }
    case 'number':
      input = `<input type="number" id="${id}" name="${field.name}" value="${esc(val)}" inputmode="numeric"${field.min !== undefined ? ` min="${field.min}"` : ''}${
        field.max !== undefined ? ` max="${field.max}"` : ''
      }${req}${describedBy}>`;
      break;
    default:
      input = `<input type="${field.type === 'url' ? 'url' : 'text'}" id="${id}" name="${field.name}" value="${esc(val)}"${field.max ? ` maxlength="${field.max}"` : ''}${
        field.type === 'url' ? ' placeholder="https://"' : ''
      }${req}${describedBy}>`;
  }
  return `<div class="field${err ? ' has-error' : ''}"${showIf}${hidden}><label for="${id}">${esc(field.label)}${star}</label>${help}${input}${errHtml}</div>`;
}

function formPage(user, form, { values = {}, errors = {} } = {}) {
  let gate = '';
  if (!user) {
    gate = `<div class="gate"><p>Log in with Discord first, so staff know who opened this ticket.</p><a class="btn btn-primary" href="/login?next=/tickets/new/${form.id}">Log in with Discord</a></div>`;
  } else if (form.audience === 'member' && config.discord.guildId && !user.member) {
    gate = `<div class="gate"><p>This ticket type is for members of the server. Join first, then come back and log in again.</p><a class="btn btn-primary" href="${esc(
      config.discord.inviteUrl,
    )}" target="_blank" rel="noopener">Join us on Discord</a> <a class="btn btn-ghost" href="/logout">Log out</a></div>`;
  }
  const errCount = Object.keys(errors).length;
  const body = gate
    ? gate
    : `<form method="post" enctype="multipart/form-data" class="fill" novalidate data-max-mb="${config.maxUploadMb}">
<input type="hidden" name="_csrf" value="${esc(user.csrf)}">
${errCount ? `<div class="alert" role="alert">Almost there: ${errCount === 1 ? 'one thing needs' : `${errCount} things need`} fixing below.${
        form.fields.some((f) => f.type === 'file') ? ' Pictures have to be added again.' : ''
      }</div>` : ''}
${form.fields.map((f) => fieldHtml(f, values, errors)).join('\n')}
<div class="submit-row"><button class="btn btn-primary" type="submit">Open ticket</button><span class="sending" hidden>Uploading…</span></div>
</form>`;
  return layout({
    user,
    title: form.title,
    active: '/tickets',
    description: form.blurb,
    body: `<section class="page narrow accent-${form.color}"><p class="crumbs"><a href="/tickets">Tickets</a> /</p><h1>${form.sensitive ? '🔒 ' : ''}${esc(form.title)}</h1>
<p class="lead">${esc(form.intro)}</p>${body}</section>`,
  });
}

// ---------- One ticket (shared by the member and staff views) ----------

function gallery(sub, files) {
  if (!files.length) return '';
  if (sub.filesPurged) return '<p class="muted">Pictures deleted.</p>';
  return `<div class="gallery">${files
    .map((f) => `<a href="/files/${esc(sub.ref)}/${esc(f.stored)}" target="_blank" rel="noopener"><img src="/files/${esc(sub.ref)}/${esc(f.stored)}" alt="${esc(f.original || '')}" loading="lazy"></a>`)
    .join('')}</div>`;
}

function answers(sub, form) {
  const rows = form.fields
    .map((field) => {
      if (field.type === 'file') {
        const files = sub.files.filter((f) => f.field === field.name);
        if (!files.length) return '';
        return `<div class="answer"><dt>${esc(field.label)}</dt><dd>${gallery(sub, files)}</dd></div>`;
      }
      const v = sub.fields[field.name];
      if (v === undefined || v === '') return '';
      let shown = typeof v === 'boolean' ? (v ? 'Yes' : 'No') : esc(v);
      if (field.type === 'url') shown = `<a href="${esc(v)}" target="_blank" rel="noopener nofollow">${esc(v)}</a>`;
      return `<div class="answer"><dt>${esc(field.label)}</dt><dd class="pre">${shown}</dd></div>`;
    })
    .join('');
  return `<dl class="answers">${rows}</dl>`;
}

const ACTION_TEXT = {
  submitted: 'opened this ticket',
  approved: 'approved this',
  denied: 'denied this',
  needs_info: 'asked for more info',
  reply: 'replied',
  replied: 'replied',
  note: 'left a staff-only note',
  closed: 'closed this ticket',
  reopened: 'reopened this ticket',
  claim: 'claimed this ticket',
  unclaim: 'unclaimed this ticket',
  auto_ask: 'checked your ticket',
  auto_answer: 'answered automatically',
  claude_reply: 'replied automatically',
};

function thread(sub, viewer) {
  const staffView = viewer === 'staff';
  const items = (sub.history || [])
    .filter((h) => staffView || !h.internal)
    .map((h) => {
      const role = h.role || (h.by === sub.userId ? 'member' : 'staff');
      const who = role === 'member' ? (staffView ? h.byName : 'You') : role === 'claude' ? `🤖 ${h.byName === 'Claude (automatic)' ? 'Claude' : h.byName}` : `${h.byName} (${h.byRank || 'staff'})`;
      const bubble = h.note || (h.files && h.files.length);
      return `<li class="msg msg-${role} ev-${esc(h.action)}${h.internal ? ' internal' : ''}${bubble ? '' : ' slim'}">
<div class="msg-head"><strong>${esc(who)}</strong> <span class="muted">${esc(ACTION_TEXT[h.action] || h.action)}</span>${h.internal ? ' <span class="tag">staff only</span>' : ''}${
        role === 'claude' ? ' <span class="tag tag-ai">automatic</span>' : ''
      } <time>${esc(fmtDate(h.at))}</time></div>${h.note ? `<p class="pre">${esc(h.note)}</p>` : ''}${h.files && h.files.length ? gallery(sub, h.files) : ''}${
        role === 'claude' && !staffView ? '<p class="small muted">This was written automatically. A staff member still looks at every ticket.</p>' : ''
      }</li>`;
    })
    .join('');
  return `<ol class="thread" data-poll="/api/tickets/${esc(sub.ref)}/stamp">${items}</ol>`;
}

function myList(user, subs) {
  const rows = subs.length
    ? `<table class="list"><thead><tr><th>Ticket</th><th>Type</th><th>Opened</th><th>Status</th></tr></thead><tbody>${subs
        .map(
          (s) => `<tr><td><a href="/me/${esc(s.ref)}"><code>${esc(s.ref)}</code></a></td><td>${esc(formTitle(s.formId))}</td><td>${esc(fmtDate(s.createdAt))}</td><td>${memberStatus(s.status)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : `<p class="muted">No tickets yet. <a href="/tickets">Open one</a>.</p>`;
  return layout({ user, title: 'My tickets', body: `<section class="page"><h1>My tickets</h1>${rows}<p><a class="btn btn-ghost btn-sm" href="/tickets">Open a new ticket</a></p></section>` });
}

const memberStatus = (status) => (status === 'needs_info' ? '<span class="badge badge-needs_info">Waiting for you</span>' : statusBadge(status));
const formTitle = (id) => (forms.find((f) => f.id === id) || { title: id }).title;

function replyForm(action, csrf, { label, placeholder = '', error = '' }) {
  return `<form method="post" action="${action}" enctype="multipart/form-data" class="fill reply" data-max-mb="${config.maxUploadMb}">
<input type="hidden" name="_csrf" value="${esc(csrf)}">
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}
<div class="field"><label for="f-note">${esc(label)}</label><textarea id="f-note" name="note" rows="4" maxlength="2000" placeholder="${esc(placeholder)}"></textarea></div>
<div class="field"><div class="drop" data-max="5" data-min="0"><input type="file" id="f-files" name="files" aria-label="Add pictures" accept="image/png,image/jpeg,image/webp,image/gif" multiple><p class="drop-text">Add up to 5 pictures: drop them here, <u>browse</u>, or paste with Ctrl+V.</p><div class="previews"></div></div></div>
<div class="submit-row"><button class="btn btn-primary" type="submit">Send</button><span class="sending" hidden>Uploading…</span></div>
</form>`;
}

function myDetail(user, sub, form, { error = '', justOpened = false } = {}) {
  const open = ['pending', 'needs_info'].includes(sub.status);
  const banner = justOpened
    ? `<div class="alert ok">Ticket opened! Staff have it now. ${
        config.discord.botToken && config.discord.dmOnUpdate ? "You'll get a Discord DM when they reply, or" : 'Check back here, or'
      } keep this page open: new messages show up by themselves.</div>`
    : sub.status === 'needs_info'
      ? '<div class="alert info">Staff are waiting for your reply. Answer below.</div>'
      : '';
  const reply = open
    ? `<h2>Reply</h2>${replyForm(`/me/${esc(sub.ref)}/reply`, user.csrf, { label: 'Message to staff', error })}
<form method="post" action="/me/${esc(sub.ref)}/close" class="close-own"><input type="hidden" name="_csrf" value="${esc(user.csrf)}"><button class="btn btn-ghost btn-sm" data-confirm="Close this ticket? You can open a new one any time.">Close my ticket</button></form>`
    : `<p class="muted">This ticket is ${esc((STATUS_TEXT[sub.status] || sub.status).toLowerCase())}. <a href="/tickets/new/${esc(form.id)}">Open a new one</a> if you need more help.</p>`;
  return layout({
    user,
    title: sub.ref,
    body: `<section class="page narrow"><p class="crumbs"><a href="/me">My tickets</a> /</p>
<h1>${form.sensitive ? '🔒 ' : ''}${esc(form.title)} <code class="ref-small">${esc(sub.ref)}</code></h1><p>${memberStatus(sub.status)} <span class="muted">Opened ${esc(fmtDate(sub.createdAt))}</span></p>
${banner}
<details class="answers-box"${justOpened ? " open" : ""}><summary>What you sent</summary>${answers(sub, form)}</details>
<h2>Conversation</h2>${thread(sub, 'member')}${reply}</section>`,
  });
}

// ---------- Staff ----------

const PRIO_BADGE = { urgent: 'Urgent', high: 'High', normal: '', low: 'Low' };
const REC = {
  looks_complete: ['ok', 'Looks complete'],
  ask_for_info: ['warn', 'Something is missing'],
  needs_staff_judgment: ['neutral', 'Needs your judgment'],
  likely_deny: ['bad', 'Likely deny'],
};

function staffList(user, subs, { status, formId, who, q }) {
  const statuses = ['open', 'pending', 'needs_info', 'approved', 'denied', 'closed', 'all'];
  const visibleForms = forms.filter((f) => staffRanks.can(user, 'view', f));
  const opt = (v, label, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label}</option>`;
  const filters = `<form class="filters" method="get" action="/staff/queue">
<select name="status" aria-label="Status">${statuses.map((s) => opt(s, s === 'open' ? 'Open' : s === 'all' ? 'All' : STATUS_TEXT[s], status)).join('')}</select>
<select name="form" aria-label="Type"><option value="">All types</option>${visibleForms.map((f) => opt(f.id, esc(f.title), formId)).join('')}</select>
<select name="who" aria-label="Claimed">${opt('', 'Anyone', who)}${opt('mine', 'Claimed by me', who)}${opt('unclaimed', 'Unclaimed', who)}</select>
<input type="search" name="q" value="${esc(q)}" placeholder="Code, username or user ID" aria-label="Search">
<button class="btn btn-ghost btn-sm">Filter</button></form>`;
  const rows = subs.length
    ? `<table class="list"><thead><tr><th>Ticket</th><th>Member</th><th>Type</th><th>Claude</th><th>Claimed</th><th>Updated</th><th>Status</th></tr></thead><tbody>${subs
        .map((s) => {
          const r = s.ai && s.ai.result;
          const prio = r && PRIO_BADGE[r.priority] ? `<span class="badge prio-${esc(r.priority)}">${PRIO_BADGE[r.priority]}</span> ` : '';
          return `<tr><td><a href="/staff/${esc(s.ref)}"><code>${esc(s.ref)}</code></a></td><td class="who"><img src="${esc(
            avatarUrl({ id: s.userId, avatar: s.avatar }, 32),
          )}" alt="" width="24" height="24"> ${esc(s.name)} <span class="muted">@${esc(s.username)}</span></td><td>${esc(formTitle(s.formId))}</td><td>${prio}${
            r ? `<span class="rec rec-${REC[r.recommendation][0]}">${REC[r.recommendation][1]}</span>` : '<span class="muted">–</span>'
          }</td><td>${s.claimedByName ? esc(s.claimedByName) : '<span class="muted">–</span>'}</td><td>${esc(fmtDate(s.updatedAt || s.createdAt))}</td><td>${statusBadge(s.status)}</td></tr>`;
        })
        .join('')}</tbody></table>`
    : '<p class="muted">Nothing here. 🎉</p>';
  return layout({ user, title: 'Ticket queue', active: '/staff/queue', body: `<section class="page wide"><p class="kicker">staff</p><h1>Ticket queue</h1>${filters}${rows}</section>` });
}

// The staff landing page: what needs doing, what's yours, what just happened.
function staffDashboard(user, { stats, attention, mine, activity, guidance }) {
  const tile = (n, label, href, color, hint) =>
    `<a class="card card-${color} stat" href="${href}"><span class="stat-n">${n}</span><span class="stat-l">${label}</span>${hint ? `<span class="small muted">${hint}</span>` : ''}</a>`;
  const ticketRow = (x) => {
    const r = x.ai && x.ai.result;
    const prio = r && PRIO_BADGE[r.priority] ? `<span class="badge prio-${esc(r.priority)}">${PRIO_BADGE[r.priority]}</span>` : '';
    return `<li><a href="/staff/${esc(x.ref)}"><img src="${esc(avatarUrl({ id: x.userId, avatar: x.avatar }, 32))}" alt="" width="28" height="28"><span class="tr-main"><span class="tr-line"><strong>${esc(x.name)}</strong> <span class="muted">· ${esc(
      formTitle(x.formId),
    )}</span></span><span class="tr-line small muted"><code>${esc(x.ref)}</code> · ${esc(ago(x.updatedAt || x.createdAt))}${x.claimedByName ? ` · ${esc(x.claimedByName)}` : ''}</span></span><span class="tr-badges">${prio}${statusBadge(x.status)}</span></a></li>`;
  };
  const list = (items, empty) => (items.length ? `<ul class="ticket-rows">${items.map(ticketRow).join('')}</ul>` : `<p class="muted">${empty}</p>`);
  const feed = activity.length
    ? `<ul class="feed">${activity
        .map(
          ({ sub, h }) =>
            `<li><span class="dot ev-${esc(h.action)}"></span><span><strong>${esc(h.role === 'claude' ? `🤖 ${h.byName === 'Claude (automatic)' ? 'Claude' : h.byName}` : h.byName)}</strong> ${esc(
              (ACTION_TEXT[h.action] || h.action).replace('this ticket', '').replace('this', '').replace('your ticket', '').trim(),
            )} <a href="/staff/${esc(sub.ref)}"><code>${esc(sub.ref)}</code></a><br><span class="small muted">${esc(ago(h.at))}</span></span></li>`,
        )
        .join('')}</ul>`
    : '<p class="muted">Nothing yet.</p>';
  const tools = [
    ['cyan', '/staff/queue', 'Ticket queue', 'Every ticket you can see, with filters and search.'],
    ...(ai.enabled() ? [['magenta', '/staff/guidance', 'Guidance', 'Not sure what to do? Show Claude the screenshots.']] : []),
    ['yellow', '/rules#punishments', 'Rules & strikes', 'The rules and the punishment system, to quote.'],
    ...(user.sysadmin ? [['cyan', '/admin/staff', 'Staff ranks', 'Add staff and change ranks.']] : []),
  ]
    .map(([c, href, t, d]) => `<a class="card card-${c} mini" href="${href}"><h3>${t}</h3><p>${d}</p></a>`)
    .join('');
  return layout({
    user,
    title: 'Staff dashboard',
    active: '/staff',
    body: `<section class="page wide">
<div class="welcome"><img src="${esc(avatarUrl(user, 128))}" alt="" width="64" height="64"><div><p class="kicker">staff dashboard</p><h1 class="plain">Welcome back, ${esc(user.name)}</h1></div></div>
<div class="stats">
${tile(stats.pending, 'Waiting for staff', '/staff/queue?status=pending', 'yellow', stats.hot ? `${stats.hot} high priority` : '')}
${tile(stats.unclaimed, 'Unclaimed', '/staff/queue?who=unclaimed', 'magenta', 'Open and nobody on it')}
${tile(stats.mine, 'Claimed by you', '/staff/queue?who=mine', 'cyan', 'Still open')}
${tile(stats.needsInfo, 'Waiting for member', '/staff/queue?status=needs_info', 'cyan', 'Asked for more info')}
${tile(stats.done24, 'Finished today', '/staff/queue?status=all', 'yellow', 'Last 24 hours')}
</div>
<div class="dash-cols">
<div class="card card-yellow box"><div class="box-head"><p class="kicker">needs attention</p><a class="more" href="/staff/queue">Queue →</a></div>${list(attention, 'Queue is empty. 🎉')}</div>
<div class="card card-cyan box"><div class="box-head"><p class="kicker">your tickets</p><a class="more" href="/staff/queue?who=mine">All →</a></div>${list(mine, 'You haven\u2019t claimed anything open. Claim a ticket to put your name on it.')}
${guidance.length ? `<p class="kicker">your guidance</p><ul class="ticket-rows">${guidance.map((g) => `<li><a href="/staff/guidance/${esc(g.id)}"><span class="tr-main">${esc((g.result?.summary || g.situation || 'Screenshots').slice(0, 80))}<br><span class="small muted"><code>${esc(g.id)}</code> · ${esc(ago(g.createdAt))}</span></span></a></li>`).join('')}</ul>` : ''}</div>
<div class="card card-magenta box"><p class="kicker">recent activity</p>${feed}</div>
</div>
<p class="kicker">tools</p>
<div class="cards tools">${tools}</div>
</section>`,
  });
}

function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 14 ? `${d} day${d === 1 ? '' : 's'} ago` : fmtDate(iso);
}

// Join requests: does "where did you find us" match FAD's official advertising places?
function adCheck(sub) {
  if (sub.formId !== 'entry' || !sub.fields || sub.fields.foundVia === 'Invited by a friend') return '';
  const where = sub.fields.foundDetails || sub.fields.foundVia;
  const ok = officialAdPlace(where);
  if (ok === null) return '';
  return ok
    ? `<div class="alert ok">✅ <strong>${esc(where)}</strong> is one of FAD's official advertising places.</div>`
    : `<div class="alert warn">⚠️ <strong>${esc(where)}</strong> is not one of FAD's official advertising places (${esc(site().adPlaces.join(', '))}). Ask them where exactly they saw FAD.</div>`;
}

function aiPanel(user, sub, form) {
  if (!ai.allowedFor(form)) {
    return form.sensitive ? '<div class="ai-panel muted">🔒 Private ticket: Claude never sees age verification tickets.</div>' : '';
  }
  const rerun = `<form method="post" action="/staff/${esc(sub.ref)}/ai-check" class="inline"><input type="hidden" name="_csrf" value="${esc(user.csrf)}"><button class="btn btn-ghost btn-sm">Check again</button></form>`;
  if (!sub.ai) {
    return `<div class="ai-panel"><h2>🤖 Claude's pre-check</h2><p class="muted">${
      sub.aiError ? `Failed: ${esc(sub.aiError)}` : 'Claude is reading this ticket… refresh in a few seconds.'
    }</p>${rerun}</div>`;
  }
  const r = sub.ai.result;
  const mark = { yes: '✅', no: '❌', unclear: '❔' };
  return `<div class="ai-panel"><div class="ai-head"><h2>🤖 Claude's pre-check</h2>${rerun}</div>
<p><span class="rec rec-${REC[r.recommendation][0]}">${REC[r.recommendation][1]}</span> ${PRIO_BADGE[r.priority] ? `<span class="badge prio-${esc(r.priority)}">${PRIO_BADGE[r.priority]} priority</span>` : ''}</p>
<p>${esc(r.summary)}</p>
${r.checklist.length ? `<ul class="checklist">${r.checklist.map((c) => `<li><span aria-label="${esc(c.met)}">${mark[c.met]}</span> <strong>${esc(c.requirement)}</strong>${c.note ? ` <span class="muted">${esc(c.note)}</span>` : ''}</li>`).join('')}</ul>` : ''}
${r.missing.length ? `<p><strong>Missing:</strong> ${r.missing.map(esc).join('; ')}</p>` : ''}
${r.flags.length ? `<div class="flags"><strong>Double-check:</strong><ul>${r.flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
${r.reason ? `<p class="muted small">${esc(r.reason)}</p>` : ''}
${r.suggested_reply ? `<details><summary>Suggested reply</summary><p class="pre">${esc(r.suggested_reply)}</p><button type="button" class="btn btn-ghost btn-sm" data-use-reply="${esc(r.suggested_reply)}">Use this reply</button></details>` : ''}
${(() => {
    const lr = sub.ai.lastRespond;
    if (!lr) return '';
    const name = esc(require('./settings').aiName());
    const what = lr.replied ? 'replied to the member' : lr.heldBack ? 'wrote a reply but held it back (not sure enough)' : 'stayed quiet';
    return `<p class="small"><strong>🤖 ${name} ${what}:</strong> <span class="muted">${esc(lr.reason)}</span></p>${
      lr.heldBack && !lr.replied ? `<details><summary>Held-back reply</summary><p class="pre">${esc(lr.heldBack)}</p><button type="button" class="btn btn-ghost btn-sm" data-use-reply="${esc(lr.heldBack)}">Use this reply</button></details>` : ''
    }`;
  })()}
<p class="small muted">Checked ${esc(fmtDate(sub.ai.at))} by ${esc(sub.ai.model)}. Claude can be wrong: look at the pictures yourself before deciding.${sub.aiError ? ` Last re-check failed: ${esc(sub.aiError)}` : ''}</p></div>`;
}

function staffDetail(user, sub, form, { error = '', info = '', draft = '' } = {}) {
  const open = ['pending', 'needs_info'].includes(sub.status);
  const decide = staffRanks.can(user, 'decide', form);
  const roleId = form.approveRole === 'artist' ? config.discord.artistRoleId : form.approveRole === 'age' ? config.discord.ageRoleId : '';
  const roleNote = form.approveRole ? (roleId && config.discord.botToken ? 'Approving gives the role automatically.' : 'Approving does not give the role automatically: give it in Discord.') : '';
  const dmNote = config.discord.botToken && config.discord.dmOnUpdate ? 'The member gets a Discord DM.' : 'The member sees it under My tickets.';
  const claim = sub.claimedBy
    ? `<span class="muted">Claimed by <strong>${esc(sub.claimedByName)}</strong></span>${sub.claimedBy === user.id ? ` <button class="btn btn-ghost btn-sm" name="action" value="unclaim">Unclaim</button>` : ''}`
    : `<button class="btn btn-ghost btn-sm" name="action" value="claim">Claim</button>`;
  const aiDraft = ai.allowedFor(form)
    ? `<div class="ai-draft"><input type="text" id="f-hint" placeholder="Optional: what should the reply say? e.g. ask for a clearer layers screenshot" aria-label="What the reply should say"><button type="button" class="btn btn-ghost btn-sm" data-ai-draft="/staff/${esc(sub.ref)}/ai-draft">✨ Draft with Claude</button></div>`
    : '';
  const actions = `<form method="post" action="/staff/${esc(sub.ref)}/action" class="fill staff-actions">
<input type="hidden" name="_csrf" value="${esc(user.csrf)}">
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}${info ? `<div class="alert ok">${esc(info)}</div>` : ''}
<div class="claim-row">${claim}</div>
<div class="field"><label for="f-note">Message</label>${aiDraft}<textarea id="f-note" name="note" rows="5" maxlength="2000" placeholder="Reply to the member, or a note for staff.">${esc(draft)}</textarea>
<p class="help">${esc(dmNote)} ${esc(roleNote)}${form.sensitive ? ' Approving, denying or closing deletes the ID pictures.' : ''}</p></div>
<div class="btn-row">
${open || decide ? '<button class="btn btn-info" name="action" value="reply">Reply</button>' : ''}
${decide && sub.status !== 'approved' ? '<button class="btn btn-approve" name="action" value="approved">Approve</button>' : ''}
${decide && sub.status !== 'denied' ? '<button class="btn btn-deny" name="action" value="denied">Deny</button>' : ''}
<button class="btn btn-ghost" name="action" value="note">Staff-only note</button>
${decide ? (open ? '<button class="btn btn-ghost" name="action" value="closed">Close</button>' : '<button class="btn btn-ghost" name="action" value="reopened">Reopen</button>') : ''}
</div>${decide ? '' : '<p class="help">As a trainee you can reply, claim and leave notes. Leave a staff-only note with your recommendation and a moderator or higher will approve or deny.</p>'}</form>`;
  return layout({
    user,
    title: `${sub.ref} · Staff`,
    active: '/staff/queue',
    body: `<section class="page narrow"><p class="crumbs"><a href="/staff/queue">Ticket queue</a> /</p>
<h1>${form.sensitive ? '🔒 ' : ''}${esc(form.title)} <code class="ref-small">${esc(sub.ref)}</code></h1>
<div class="member-card"><img src="${esc(avatarUrl({ id: sub.userId, avatar: sub.avatar }, 96))}" alt="" width="56" height="56">
<div><strong>${esc(sub.name)}</strong> <span class="muted">@${esc(sub.username)}</span><br><span class="muted">ID <code>${esc(sub.userId)}</code> · Account created ${esc(
      fmtDate(snowflakeDate(sub.userId)),
    )}${sub.member === false ? ' · <strong>not in the server</strong>' : ''}</span><br><a href="https://discord.com/users/${esc(sub.userId)}" target="_blank" rel="noopener">Open in Discord</a></div>
<div class="right">${statusBadge(sub.status)}</div></div>
${adCheck(sub)}${aiPanel(user, sub, form)}
<h2>Ticket</h2>${answers(sub, form)}
<h2>Conversation</h2>${thread(sub, 'staff')}
<h2>Respond</h2>${actions}</section>`,
  });
}

// ---------- System admin ----------

function adminStaff(user, { error = '', info = '', id = '' } = {}) {
  const rows = staffRanks.list();
  const opts = (cur) =>
    staffRanks.RANKS.map((r) => `<option value="${r.id}"${r.id === cur ? ' selected' : ''}>${r.label}</option>`).join('') + '<option value="none">Remove from staff</option>';
  const person = (r) => {
    const u = r.user;
    return `<span class="who"><img src="${esc(avatarUrl(u || { id: r.id }, 32))}" alt="" width="24" height="24">${u ? `${esc(u.name)} <span class="muted">@${esc(u.username)}</span>` : '<span class="muted">Not logged in yet</span>'}</span><br><code class="small">${esc(r.id)}</code>`;
  };
  const table = `<table class="list"><thead><tr><th>Person</th><th>Rank</th><th>Given by</th><th></th></tr></thead><tbody>${rows
    .map((r) =>
      r.fixed
        ? `<tr><td>${person(r)}</td><td><span class="badge rank-system_admin">System admin</span></td><td class="muted">Server settings</td><td></td></tr>`
        : `<tr><td>${person(r)}</td><td><span class="badge rank-${esc(r.rank)}">${esc(staffRanks.rankLabel(r.rank))}</span></td><td class="muted">${esc(r.byName || '')}<br><span class="small">${esc(fmtDate(r.at))}</span></td>
<td><form method="post" action="/admin/staff" class="rank-form"><input type="hidden" name="_csrf" value="${esc(user.csrf)}"><input type="hidden" name="id" value="${esc(r.id)}">
<select name="rank" aria-label="New rank for ${esc(r.user?.name || r.id)}">${opts(r.rank)}</select> <button class="btn btn-ghost btn-sm">Save</button></form></td></tr>`,
    )
    .join('')}</tbody></table>`;
  const log = staffRanks
    .log()
    .slice(0, 30)
    .map((l) => `<li><time>${esc(fmtDate(l.at))}</time> <strong>${esc(l.byName)}</strong> changed ${esc(l.name || l.id)}: ${esc(staffRanks.rankLabel(l.from) || 'not staff')} → ${esc(staffRanks.rankLabel(l.to) || 'not staff')}</li>`)
    .join('');
  const perms = `<table class="list perms"><thead><tr><th></th><th>Trainee</th><th>Moderator</th><th>Admin</th><th>High Council</th><th>System admin</th></tr></thead><tbody>
<tr><td>Read tickets, claim, reply, staff notes, Claude drafts</td><td>✅</td><td>✅</td><td>✅</td><td>✅</td><td>✅</td></tr>
<tr><td>Approve, deny, close, reopen</td><td>–</td><td>✅</td><td>✅</td><td>✅</td><td>✅</td></tr>
<tr><td>Age verification tickets (ID pictures)</td><td>–</td><td>✅</td><td>✅</td><td>✅</td><td>✅</td></tr>
<tr><td>Leadership tickets</td><td>–</td><td>–</td><td>–</td><td>✅</td><td>✅</td></tr>
<tr><td>Give and change ranks</td><td>–</td><td>–</td><td>–</td><td>–</td><td>✅</td></tr></tbody></table>`;
  const syncing = discordRolesNote();
  return layout({
    user,
    title: 'Staff ranks',
    active: '/admin/staff',
    body: `<section class="page wide"><h1>Staff ranks</h1>
<p class="lead">Who is staff on the website, and what they can do. Changes apply on their next click.${syncing}</p>
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}${info ? `<div class="alert ok">${esc(info)}</div>` : ''}
<form method="post" action="/admin/staff" class="add-staff"><input type="hidden" name="_csrf" value="${esc(user.csrf)}">
<div class="field"><label for="f-id">Add someone: Discord user ID</label><input type="text" id="f-id" name="id" value="${esc(id)}" inputmode="numeric" placeholder="e.g. 123456789012345678" required>
<p class="help">In Discord, turn on Developer Mode (Settings → Advanced), then right-click their name → Copy User ID. Their name shows here once they log in to the site${
      config.discord.botToken ? ' (or right away, with the bot token)' : ''
    }.</p></div>
<div class="field"><label for="f-rank">Rank</label><select id="f-rank" name="rank">${staffRanks.RANKS.map((r) => `<option value="${r.id}"${r.id === 'trainee' ? ' selected' : ''}>${r.label}</option>`).join('')}</select></div>
<button class="btn btn-primary">Add to staff</button></form>
<h2>Staff</h2>${table}
<h2>What each rank can do</h2>${perms}
${log ? `<h2>Recent changes</h2><ul class="rank-log">${log}</ul>` : ''}</section>`,
  });
}

function discordRolesNote() {
  const set = Object.values(config.discord.rankRoleIds).filter(Boolean).length;
  if (!set) return ' Discord roles are not changed: set the rank role IDs and the bot token in the server settings to keep them in step.';
  if (!config.discord.botToken) return ' Discord roles are not changed because no bot token is set.';
  return ' The matching Discord role is given or removed too.';
}

function snowflakeDate(id) {
  try {
    return new Date(Number((BigInt(id) >> 22n) + 1420070400000n)).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

// ---------- Guidance ----------

const SEVERITY = {
  no_rule_broken: ['ok', 'No rule broken'],
  minor: ['neutral', 'Minor'],
  moderate: ['warn', 'Moderate'],
  serious: ['bad', 'Serious'],
  critical: ['bad', 'Critical'],
};

function guidanceHome(user, list, { error = '', situation = '', ticketRef = '' } = {}) {
  const off = !ai.enabled();
  const form = off
    ? '<div class="alert">Guidance needs Claude. Add an Anthropic API key in the server settings.</div>'
    : `<form method="post" action="/staff/guidance" enctype="multipart/form-data" class="fill" data-max-mb="${config.maxUploadMb}">
<input type="hidden" name="_csrf" value="${esc(user.csrf)}">
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}
<div class="field"><label for="f-shots">Screenshots</label>
<div class="drop" data-max="8" data-min="0"><input type="file" id="f-shots" name="shots" accept="image/png,image/jpeg,image/webp,image/gif" multiple><p class="drop-text">Drop up to 8 screenshots here, <u>browse</u>, or paste with Ctrl+V. Crop out anything not needed.</p><div class="previews"></div></div>
<p class="help">⚠️ Never upload anything showing minors, or banned content from rule 6. Describe it in words instead and report it to Discord (dis.gd/report).</p></div>
<div class="field"><label for="f-situation">What's going on?</label>
<textarea id="f-situation" name="situation" rows="5" maxlength="4000" placeholder="e.g. Two members are arguing in #general, one keeps pinging the other after being asked to stop. What do I do and what do I say?">${esc(situation)}</textarea></div>
<div class="field"><label for="f-ticket">Ticket code <span class="muted">(optional)</span></label>
<input type="text" id="f-ticket" name="ticketRef" maxlength="12" placeholder="FAD-XXXXXX" value="${esc(ticketRef)}">
<p class="help">If this is about a ticket, you can add Claude's steps to it as a staff-only note.</p></div>
<button class="btn btn-primary">Ask Claude</button></form>`;
  const rows = list.length
    ? `<table class="list"><thead><tr><th>Code</th><th>Asked by</th><th>About</th><th>Result</th><th>When</th></tr></thead><tbody>${list
        .slice(0, 50)
        .map((g) => {
          const sev = g.result && SEVERITY[g.result.severity];
          return `<tr><td><a href="/staff/guidance/${esc(g.id)}"><code>${esc(g.id)}</code></a></td><td>${esc(g.byName)}</td><td>${esc(
            (g.result?.summary || g.situation || 'Screenshots').slice(0, 90)
          )}</td><td>${sev ? `<span class="rec rec-${sev[0]}">${sev[1]}</span>` : g.status === 'failed' ? '<span class="muted">Failed</span>' : '<span class="muted">Thinking…</span>'}</td><td class="muted small">${esc(fmtDate(g.createdAt))}</td></tr>`;
        })
        .join('')}</tbody></table>`
    : '<p class="muted">No guidance asked yet.</p>';
  return layout({
    user,
    title: 'Guidance · Staff',
    active: '/staff/guidance',
    body: `<section class="page narrow"><h1>🧭 Guidance</h1>
<p class="lead">Not sure what to do or say? Show Claude the screenshots and it gives you steps that follow FAD's rules, plus messages you can send. You decide: Claude only advises.</p>
${form}
<h2>${staffRanks.can(user, 'leadership') ? 'All guidance' : 'Your guidance'}</h2>${rows}
<p class="small muted">Only you${staffRanks.can(user, 'leadership') ? '' : ' and High Council'} can see your guidance. Screenshots are deleted after ${config.retentionDays} days.</p></section>`,
  });
}

function guidanceResult(g) {
  if (g.status === 'thinking') return '<div class="ai-panel"><p class="muted">🤔 Claude is looking at this… the page updates by itself.</p></div>';
  if (g.status === 'failed' || !g.result) return `<div class="ai-panel"><p>Claude couldn't answer this one${g.error ? `: ${esc(g.error)}` : ''}. Ask a senior staff member, or try again with a description.</p></div>`;
  const r = g.result;
  const sev = SEVERITY[r.severity] || ['info', r.severity];
  const copy = (text) => `<button type="button" class="btn btn-ghost btn-sm" data-copy-text="${esc(text)}">Copy</button>`;
  return `<div class="ai-panel guidance">
<p><span class="rec rec-${sev[0]}">${esc(sev[1])}</span>${r.escalate.needed ? ` <span class="badge prio-high">⬆ Escalate to ${esc(r.escalate.to || 'High Council')}</span>` : ''}${r.needs_age_check ? ' <span class="badge prio-high">🔞 Age check needed</span>' : ''}</p>
<p>${esc(r.summary)}</p>
${r.rules.length ? `<h2>Rules that apply</h2><ul class="rule-hits">${r.rules.map((x) => `<li><strong>${esc(x.rule)}</strong><blockquote>${esc(resolveMentions(x.quote))}</blockquote><span>${esc(x.why)}</span></li>`).join('')}</ul>` : ''}
<h2>What to do</h2><ol class="steps">${r.steps.map((x) => `<li><strong>${esc(x.title)}</strong><br>${esc(x.detail)}</li>`).join('')}</ol>
${r.messages.length ? `<h2>What to say</h2>${r.messages.map((m) => `<div class="say"><div class="say-head"><span class="muted">To ${esc(m.to)}</span>${copy(m.text)}</div><p class="pre">${esc(m.text)}</p></div>`).join('')}` : ''}
${r.escalate.needed && r.escalate.why ? `<p><strong>Why escalate:</strong> ${esc(r.escalate.why)}</p>` : ''}
${r.keep_as_evidence.length ? `<p><strong>Keep as evidence:</strong></p><ul>${r.keep_as_evidence.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${r.unclear.length ? `<div class="flags"><strong>Check before acting:</strong><ul>${r.unclear.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
<p class="small muted">Answered by ${esc(g.model || 'Claude')}. Claude can be wrong: you and your team make the call.</p></div>`;
}

function guidanceDetail(user, g, { ticket = null, info = '' } = {}) {
  const shots = g.files.length
    ? g.filesPurged
      ? '<p class="muted">Screenshots deleted.</p>'
      : `<div class="gallery">${g.files.map((f) => `<a href="/guidance-files/${esc(g.id)}/${esc(f.stored)}" target="_blank" rel="noopener"><img src="/guidance-files/${esc(g.id)}/${esc(f.stored)}" alt="${esc(f.original || '')}" loading="lazy"></a>`).join('')}</div>`
    : '';
  const followups = (g.followups || [])
    .map((f) => `<li><p><strong>${esc(f.by)}:</strong> ${esc(f.question)}</p>${f.answer ? `<div class="ai-panel"><p class="pre">${esc(f.answer)}</p></div>` : `<p class="muted">${esc(f.error || '')}</p>`}</li>`)
    .join('');
  const toTicket =
    ticket && g.result
      ? `<form method="post" action="/staff/guidance/${esc(g.id)}/to-ticket" class="inline"><input type="hidden" name="_csrf" value="${esc(user.csrf)}"><button class="btn btn-ghost btn-sm">Add steps to ${esc(ticket.ref)} as staff note</button></form> <a class="btn btn-ghost btn-sm" href="/staff/${esc(ticket.ref)}">Open ${esc(ticket.ref)}</a>`
      : '';
  const ask =
    g.status === 'done'
      ? `<form method="post" action="/staff/guidance/${esc(g.id)}/ask" class="fill"><input type="hidden" name="_csrf" value="${esc(user.csrf)}">
<div class="field"><label for="f-q">Ask a follow-up</label><textarea id="f-q" name="question" rows="3" maxlength="2000" placeholder="e.g. They replied saying it was a joke. Does that change anything?"></textarea></div>
<button class="btn btn-info">Ask</button></form>`
      : '';
  return layout({
    user,
    title: `${g.id} · Guidance`,
    active: '/staff/guidance',
    body: `<section class="page narrow"${g.status === 'thinking' ? ` data-poll="/api/guidance/${esc(g.id)}/stamp" data-every="4000" data-stamp="${esc(`${g.status}|${g.updatedAt}|${(g.followups || []).length}`)}"` : ''}><p class="crumbs"><a href="/staff/guidance">Guidance</a> /</p>
<h1>🧭 Guidance <code class="ref-small">${esc(g.id)}</code></h1>
${info ? `<div class="alert ok">${esc(info)}</div>` : ''}
<p class="muted small">Asked by ${esc(g.byName)} (${esc(g.byRank)}) · ${esc(fmtDate(g.createdAt))}${g.ticketRef ? ` · about <code>${esc(g.ticketRef)}</code>` : ''}</p>
${g.situation ? `<p class="pre">${esc(g.situation)}</p>` : ''}${shots}
${guidanceResult(g)}
${toTicket ? `<p>${toTicket}</p>` : ''}
${followups ? `<h2 id="followups">Follow-ups</h2><ol class="thread plain">${followups}</ol>` : ''}
${ask}</section>`,
  });
}

function adminSettings(user, list, last, { saved = false } = {}) {
  const off = !ai.enabled();
  const textRows = list
    .filter((x) => x.type !== 'bool')
    .map((x) =>
      x.type === 'textarea'
        ? `<div class="field"><label for="s-${esc(x.key)}">${esc(x.title)}</label><p class="help">${esc(x.help)}</p><textarea id="s-${esc(x.key)}" name="${esc(x.key)}" rows="3" maxlength="${x.max}"${off ? ' disabled' : ''}>${esc(x.value)}</textarea></div>`
        : `<div class="field"><label for="s-${esc(x.key)}">${esc(x.title)}</label><p class="help">${esc(x.help)}</p><input type="text" id="s-${esc(x.key)}" name="${esc(x.key)}" maxlength="${x.max}" value="${esc(x.value)}"${off ? ' disabled' : ''}></div>`,
    )
    .join('');
  const rows = list
    .filter((x) => x.type === 'bool')
    .map(
      (x) => `<label class="card card-${x.value ? 'cyan' : 'magenta'} setting"><span class="switch"><input type="checkbox" name="${esc(x.key)}"${x.value ? ' checked' : ''}${off ? ' disabled' : ''}><span class="slider" aria-hidden="true"></span></span><span><strong>${esc(x.title)}</strong><span class="muted">${esc(x.help)}</span></span></label>`,
    )
    .join('');
  return layout({
    user,
    title: 'Settings',
    active: '/admin/settings',
    body: `<section class="page narrow"><p class="kicker">system admin</p><h1>Settings</h1>
<p class="lead">What Claude may do on its own. Changes apply right away, no restart.</p>
${saved ? '<div class="alert ok">Saved.</div>' : ''}${off ? '<div class="alert warn">Claude is off: add an Anthropic API key in the server\u2019s Startup variables first.</div>' : ''}
<form method="post" action="/admin/settings" class="settings"><input type="hidden" name="_csrf" value="${esc(user.csrf)}">
<h2>What Claude may do</h2>
${rows}
<h2>Name and personality</h2>
<div class="card card-yellow box">${textRows}</div>
<p class="help">Whatever is on: Claude never approves, denies or closes tickets, never sees age verification tickets, labels every message it writes as automatic, and stops talking in a ticket once a staff member claims or replies to it. "Chat" includes "answer obvious questions".</p>
<button class="btn btn-primary"${off ? ' disabled' : ''}>Save settings</button></form>
${last ? `<p class="small muted">Last changed by ${esc(last.by)} · ${esc(fmtDate(last.at))}</p>` : '<p class="small muted">Not changed yet: these are the values from the server\u2019s Startup variables.</p>'}
</section>`,
  });
}

function message(user, title, text, status = 200) {
  return { status, html: layout({ user, title, body: `<section class="page narrow center"><h1>${esc(title)}</h1><p class="lead">${md(text)}</p><a class="btn btn-ghost" href="/">Home</a></section>` }) };
}

module.exports = {
  esc,
  site,
  home,
  memberHome,
  staffDashboard,
  faq,
  rules,
  supportUs,
  privacy,
  ticketsHub,
  formPage,
  myList,
  myDetail,
  staffList,
  staffDetail,
  adminStaff,
  adminSettings,
  guidanceHome,
  guidanceDetail,
  message,
};
