'use strict';
// Server-rendered HTML pages. Every value from users goes through esc().

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { forms, isShown } = require('./forms');
const { avatarUrl, STATUS_TEXT } = require('./discord');

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// **bold** and [text](https://link or /path), nothing else.
function md(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]*)\)/g, (_, label, url) => {
      const external = url.startsWith('http');
      return `<a href="${url}"${external ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
    });
}

// Site text: data/site.json (kept across updates) wins over content/site.json.
let siteCache = { mtime: 0, file: '', data: null };
function site() {
  const custom = path.join(config.dataDir, 'site.json');
  const file = fs.existsSync(custom) ? custom : path.join(config.root, 'content', 'site.json');
  const mtime = fs.statSync(file).mtimeMs;
  if (siteCache.file !== file || siteCache.mtime !== mtime) {
    try {
      siteCache = { file, mtime, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (err) {
      console.error(`[site] ${file} is not valid JSON (${err.message}); keeping the previous text.`);
      if (!siteCache.data) siteCache.data = JSON.parse(fs.readFileSync(path.join(config.root, 'content', 'site.json'), 'utf8'));
    }
  }
  return siteCache.data;
}

function logoSrc() {
  for (const name of ['logo.png', 'logo.webp', 'logo.svg']) {
    if (fs.existsSync(path.join(config.dataDir, 'branding', name))) return `/branding/${name}`;
  }
  return '/img/logo.svg';
}

const fmtDate = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';

function statusBadge(status) {
  return `<span class="badge badge-${esc(status)}">${esc(STATUS_TEXT[status] || status)}</span>`;
}

function layout({ title, user, body, active = '', description }) {
  const s = site();
  const nav = [
    ['/', 'Home'],
    ['/faq', 'FAQ'],
    ['/rules', 'Rules'],
    ['/forms', 'Forms'],
    ['/support-us', 'Support us'],
  ];
  if (user && user.staff) nav.push(['/staff', 'Staff']);
  const navHtml = nav
    .map(([href, label]) => `<a href="${href}"${active === href ? ' class="active" aria-current="page"' : ''}>${label}</a>`)
    .join('');
  const userHtml = user
    ? `<a class="me" href="/me" title="My requests"><img src="${esc(avatarUrl(user, 64))}" alt="" width="28" height="28"><span>${esc(user.name)}</span></a>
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
<link rel="icon" href="${logoSrc()}">
<link rel="stylesheet" href="/css/site.css">
<script src="/js/site.js" defer></script>
</head>
<body>
<header class="topbar">
  <a class="brand" href="/"><img src="${logoSrc()}" alt="" width="40" height="40"><span>${esc(s.short || 'FAD')}</span></a>
  <button class="nav-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav id="nav">${navHtml}</nav>
  <div class="account">${userHtml}</div>
</header>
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
    .slice(0, 3)
    .map((f) => `<a class="card card-${f.color}" href="/forms/${f.id}"><h3>${esc(f.title)}</h3><p>${esc(f.blurb)}</p><span class="more">Open form →</span></a>`)
    .join('');
  return layout({
    user,
    active: '/',
    body: `
<section class="hero">
  <div class="glow" aria-hidden="true"></div>
  <img class="hero-logo" src="${logoSrc()}" alt="${esc(s.name)} logo" width="220" height="220">
  <h1 class="hero-title"><span>Furries</span> <span>After</span> <span>Dark</span></h1>
  <p class="lead">${md(s.tagline)}</p>
  <div class="cta">
    <a class="btn btn-primary" href="${esc(config.discord.inviteUrl)}" target="_blank" rel="noopener">Join us on Discord</a>
    <a class="btn btn-ghost" href="/forms">Tickets &amp; forms</a>
  </div>
  <p class="age-note">18+ only</p>
</section>
<section class="section highlights">
  ${(s.highlights || []).map((h, i) => `<div class="highlight h${i % 3}"><h2>${esc(h.title)}</h2><p>${md(h.text)}</p></div>`).join('')}
</section>
<section class="section">
  <h2 class="section-title">Skip the back-and-forth</h2>
  <p class="section-lead">Fill in a form, get a reference code, paste it in your ticket. Staff see everything at once.</p>
  <div class="cards">${cards}</div>
  <p class="center"><a href="/forms">All forms →</a></p>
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
    <div class="faq">${(s.faq || []).map((f) => `<details><summary>${esc(f.q)}</summary><p>${md(f.a)}</p></details>`).join('')}</div></section>`,
  });
}

function rules(user) {
  const s = site();
  return layout({
    user,
    title: 'Rules',
    active: '/rules',
    body: `<section class="page"><h1>Rules</h1>${s.rulesIntro ? `<p class="muted">${md(s.rulesIntro)}</p>` : ''}
    <ol class="rules">${(s.rules || []).map((r) => `<li><h3>${esc(r.title)}</h3><p>${md(r.text)}</p></li>`).join('')}</ol></section>`,
  });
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
<li>What you send in a form, and the pictures you upload.</li>
<li>One encrypted login cookie, which expires after 7 days or when you log out.</li>
</ul>
<h2>Who sees it</h2>
<p>Only the ${esc(s.name)} staff team, or for the leadership form only the leadership team. Form answers are also posted to a private staff channel on Discord.</p>
<h2>How long</h2>
<p>Uploaded pictures are deleted from the website ${config.retentionDays > 0 ? `${config.retentionDays} days` : 'some time'} after your request is finished. Ask staff in a ticket if you want your answers deleted sooner.</p>
<h2>What we don't do</h2>
<p>No ads, no trackers, no analytics, no selling data. ID documents are never uploaded here.</p></section>`,
  });
}

// ---------- Forms ----------

function formsHub(user) {
  return layout({
    user,
    title: 'Forms',
    active: '/forms',
    body: `<section class="page"><h1>Tickets &amp; forms</h1>
<p class="lead">Pick what you need. Each form asks for everything staff need at once, so your ticket gets sorted in one go instead of over a few days.</p>
<ol class="how">
  <li><strong>Log in with Discord</strong> so staff know who you are.</li>
  <li><strong>Fill in the form.</strong> You'll get a reference code like <code>FAD-7KQ2XM</code>.</li>
  <li><strong>Paste the code in your ticket</strong> on Discord (or open one). Staff see everything and you can follow it under <a href="/me">My requests</a>.</li>
</ol>
<div class="cards">${forms
      .map(
        (f) => `<a class="card card-${f.color}" href="/forms/${f.id}"><h3>${esc(f.title)}</h3><p>${esc(f.blurb)}</p><span class="more">${
          f.guide ? 'How it works →' : 'Open form →'
        }</span></a>`,
      )
      .join('')}</div></section>`,
  });
}

function ageGuide(user) {
  const g = site().ageGuide || { intro: '', steps: [] };
  return layout({
    user,
    title: 'Age verification',
    active: '/forms',
    body: `<section class="page narrow"><p class="crumbs"><a href="/forms">Forms</a> /</p><h1>Age verification</h1>
<p class="lead">${md(g.intro)}</p>
<ol class="steps">${g.steps.map((x) => `<li>${md(x)}</li>`).join('')}</ol>
<a class="btn btn-primary" href="${esc(config.discord.inviteUrl)}" target="_blank" rel="noopener">Open Discord</a></section>`,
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
  <p class="drop-text">Drop ${max > 1 ? `up to ${max} pictures` : 'a picture'} here or <u>browse</u>${min > 1 ? ` (at least ${min})` : ''}. PNG, JPG, WebP or GIF, up to ${config.maxUploadMb} MB each.</p>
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

function formPage(user, form, { values = {}, errors = {}, notice = '' } = {}) {
  let gate = '';
  if (!user) {
    gate = `<div class="gate"><p>Log in with Discord first, so staff know who sent this.</p><a class="btn btn-primary" href="/login?next=/forms/${form.id}">Log in with Discord</a></div>`;
  } else if (form.audience === 'member' && config.discord.guildId && !user.member) {
    gate = `<div class="gate"><p>This form is for members of the server. Join first, then come back and log in again.</p><a class="btn btn-primary" href="${esc(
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
${notice ? `<div class="alert">${esc(notice)}</div>` : ''}
${form.fields.map((f) => fieldHtml(f, values, errors)).join('\n')}
<div class="submit-row"><button class="btn btn-primary" type="submit">Send to ${form.leadership ? 'leadership' : 'staff'}</button><span class="sending" hidden>Uploading…</span></div>
</form>`;
  return layout({
    user,
    title: form.title,
    active: '/forms',
    description: form.blurb,
    body: `<section class="page narrow accent-${form.color}"><p class="crumbs"><a href="/forms">Forms</a> /</p><h1>${esc(form.title)}</h1>
<p class="lead">${esc(form.intro)}</p>${body}</section>`,
  });
}

function submitted(user, sub, form) {
  return layout({
    user,
    title: 'Sent!',
    body: `<section class="page narrow center"><h1>Sent to ${form.leadership ? 'leadership' : 'staff'}!</h1>
<p class="lead">Your reference code:</p>
<p class="refcode"><code id="ref">${esc(sub.ref)}</code> <button class="btn btn-ghost btn-sm" data-copy="#ref">Copy</button></p>
<ol class="steps left">
  <li>Go to your ticket on Discord (or open a <strong>${esc(form.title)}</strong> ticket if you don't have one yet).</li>
  <li>Paste <strong>${esc(sub.ref)}</strong> in it. That's all staff need.</li>
  <li>Follow along under <a href="/me/${esc(sub.ref)}">My requests</a>. If staff need anything else, you can add it there.</li>
</ol>
<a class="btn btn-primary" href="${esc(config.discord.inviteUrl)}" target="_blank" rel="noopener">Back to Discord</a></section>`,
  });
}

// ---------- Submission detail (shared by the member and staff views) ----------

function answers(sub, form, viewerIsStaff) {
  const rows = form.fields
    .map((field) => {
      if (field.type === 'file') {
        const files = sub.files.filter((f) => f.field === field.name);
        if (!files.length) return '';
        const pics = sub.filesPurged
          ? '<p class="muted">Pictures deleted after the retention period.</p>'
          : `<div class="gallery">${files
              .map((f) => `<a href="/files/${esc(sub.ref)}/${esc(f.stored)}" target="_blank" rel="noopener"><img src="/files/${esc(sub.ref)}/${esc(f.stored)}" alt="${esc(f.original)}" loading="lazy"></a>`)
              .join('')}</div>`;
        return `<div class="answer"><dt>${esc(field.label)}</dt><dd>${pics}</dd></div>`;
      }
      const v = sub.fields[field.name];
      if (v === undefined || v === '') return '';
      let shown = typeof v === 'boolean' ? (v ? 'Yes' : 'No') : esc(v);
      if (field.type === 'url') shown = `<a href="${esc(v)}" target="_blank" rel="noopener nofollow">${esc(v)}</a>`;
      return `<div class="answer"><dt>${esc(field.label)}</dt><dd class="pre">${shown}</dd></div>`;
    })
    .join('');
  const history = (sub.history || [])
    .filter((h) => viewerIsStaff || !h.internal)
    .map(
      (h) => `<li class="ev ev-${esc(h.action)}${h.internal ? ' internal' : ''}"><div class="ev-head"><strong>${esc(h.byName)}</strong> ${esc(actionText(h.action))}${
        h.internal ? ' <span class="tag">staff only</span>' : ''
      } <time>${esc(fmtDate(h.at))}</time></div>${h.note ? `<p class="pre">${esc(h.note)}</p>` : ''}${
        h.files && h.files.length && !sub.filesPurged
          ? `<div class="gallery">${h.files.map((f) => `<a href="/files/${esc(sub.ref)}/${esc(f.stored)}" target="_blank" rel="noopener"><img src="/files/${esc(sub.ref)}/${esc(f.stored)}" alt="" loading="lazy"></a>`).join('')}</div>`
          : ''
      }</li>`,
    )
    .join('');
  return `<dl class="answers">${rows}</dl>${history ? `<h2>Activity</h2><ol class="timeline">${history}</ol>` : ''}`;
}

function actionText(action) {
  return (
    {
      submitted: 'sent the form',
      approved: 'approved this',
      denied: 'denied this',
      needs_info: 'asked for more info',
      replied: 'added more info',
      note: 'left a note',
      closed: 'closed this',
      reopened: 'reopened this',
    }[action] || action
  );
}

function myList(user, subs) {
  const rows = subs.length
    ? `<table class="list"><thead><tr><th>Code</th><th>Form</th><th>Sent</th><th>Status</th></tr></thead><tbody>${subs
        .map(
          (s) => `<tr><td><a href="/me/${esc(s.ref)}"><code>${esc(s.ref)}</code></a></td><td>${esc(formTitle(s.formId))}</td><td>${esc(fmtDate(s.createdAt))}</td><td>${statusBadge(s.status)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : `<p class="muted">Nothing yet. <a href="/forms">Fill in a form</a>.</p>`;
  return layout({ user, title: 'My requests', body: `<section class="page"><h1>My requests</h1>${rows}</section>` });
}

const formTitle = (id) => (forms.find((f) => f.id === id) || { title: id }).title;

function myDetail(user, sub, form, { error = '' } = {}) {
  const canReply = ['needs_info', 'pending'].includes(sub.status);
  const reply = canReply
    ? `<h2>${sub.status === 'needs_info' ? 'Staff asked for more info' : 'Add more info'}</h2>
<form method="post" action="/me/${esc(sub.ref)}/reply" enctype="multipart/form-data" class="fill" data-max-mb="${config.maxUploadMb}">
<input type="hidden" name="_csrf" value="${esc(user.csrf)}">
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}
<div class="field"><label for="f-note">Message to staff</label><textarea id="f-note" name="note" rows="4" maxlength="2000" required></textarea></div>
<div class="field"><label for="f-files">Pictures <span class="opt">(optional)</span></label><div class="drop" data-max="5" data-min="0"><input type="file" id="f-files" name="files" accept="image/png,image/jpeg,image/webp,image/gif" multiple><p class="drop-text">Drop up to 5 pictures here or <u>browse</u>.</p><div class="previews"></div></div></div>
<div class="submit-row"><button class="btn btn-primary" type="submit">Send</button><span class="sending" hidden>Uploading…</span></div>
</form>`
    : '';
  return layout({
    user,
    title: sub.ref,
    body: `<section class="page narrow"><p class="crumbs"><a href="/me">My requests</a> /</p>
<h1>${esc(form.title)} <code class="ref-small">${esc(sub.ref)}</code></h1><p>${statusBadge(sub.status)} <span class="muted">Sent ${esc(fmtDate(sub.createdAt))}</span></p>
${answers(sub, form, false)}${reply}</section>`,
  });
}

// ---------- Staff ----------

function staffList(user, subs, { status, formId, q }) {
  const statuses = ['open', 'pending', 'needs_info', 'approved', 'denied', 'closed', 'all'];
  const visibleForms = forms.filter((f) => !f.guide && (!f.leadership || user.leadership));
  const filters = `<form class="filters" method="get">
<select name="status" aria-label="Status">${statuses
    .map((s) => `<option value="${s}"${s === status ? ' selected' : ''}>${s === 'open' ? 'Open (pending + needs info)' : s === 'all' ? 'All' : STATUS_TEXT[s]}</option>`)
    .join('')}</select>
<select name="form" aria-label="Form"><option value="">All forms</option>${visibleForms
    .map((f) => `<option value="${f.id}"${f.id === formId ? ' selected' : ''}>${esc(f.title)}</option>`)
    .join('')}</select>
<input type="search" name="q" value="${esc(q)}" placeholder="Code, username or user ID" aria-label="Search">
<button class="btn btn-ghost btn-sm">Filter</button></form>`;
  const rows = subs.length
    ? `<table class="list"><thead><tr><th>Code</th><th>Member</th><th>Form</th><th>Sent</th><th>Status</th></tr></thead><tbody>${subs
        .map(
          (s) => `<tr><td><a href="/staff/${esc(s.ref)}"><code>${esc(s.ref)}</code></a></td><td class="who"><img src="${esc(
            avatarUrl({ id: s.userId, avatar: s.avatar }, 32),
          )}" alt="" width="24" height="24"> ${esc(s.name)} <span class="muted">@${esc(s.username)}</span></td><td>${esc(formTitle(s.formId))}</td><td>${esc(fmtDate(s.createdAt))}</td><td>${statusBadge(
            s.status,
          )}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p class="muted">Nothing here. 🎉</p>';
  return layout({ user, title: 'Staff', active: '/staff', body: `<section class="page wide"><h1>Staff queue</h1>${filters}${rows}</section>` });
}

function staffDetail(user, sub, form, { error = '', info = '' } = {}) {
  const roleNote =
    form.approveRole === 'artist' && config.discord.artistRoleId && config.discord.botToken
      ? 'Approving gives them the Verified Artist/Seller role automatically.'
      : form.approveRole === 'artist'
        ? 'Approving does not give the role automatically (no bot token / ARTIST_ROLE_ID set): give it in Discord.'
        : '';
  const dmNote = config.discord.botToken && config.discord.dmOnUpdate ? 'The member gets a DM with your message.' : 'The member sees your message under My requests on the website.';
  const actions = `<form method="post" action="/staff/${esc(sub.ref)}/action" class="fill staff-actions">
<input type="hidden" name="_csrf" value="${esc(user.csrf)}">
${error ? `<div class="alert" role="alert">${esc(error)}</div>` : ''}${info ? `<div class="alert ok">${esc(info)}</div>` : ''}
<div class="field"><label for="f-note">Message</label><textarea id="f-note" name="note" rows="3" maxlength="2000" placeholder="Required when asking for more info or denying."></textarea>
<p class="help">${esc(dmNote)} ${esc(roleNote)}</p></div>
<div class="btn-row">
${sub.status !== 'approved' ? '<button class="btn btn-approve" name="action" value="approved">Approve</button>' : ''}
${['pending', 'needs_info'].includes(sub.status) ? '<button class="btn btn-info" name="action" value="needs_info">Ask for more info</button>' : ''}
${sub.status !== 'denied' ? '<button class="btn btn-deny" name="action" value="denied">Deny</button>' : ''}
<button class="btn btn-ghost" name="action" value="note">Staff-only note</button>
${['pending', 'needs_info'].includes(sub.status) ? '<button class="btn btn-ghost" name="action" value="closed">Close</button>' : '<button class="btn btn-ghost" name="action" value="reopened">Reopen</button>'}
</div></form>`;
  return layout({
    user,
    title: `${sub.ref} · Staff`,
    active: '/staff',
    body: `<section class="page narrow"><p class="crumbs"><a href="/staff">Staff queue</a> /</p>
<h1>${esc(form.title)} <code class="ref-small">${esc(sub.ref)}</code></h1>
<div class="member-card"><img src="${esc(avatarUrl({ id: sub.userId, avatar: sub.avatar }, 96))}" alt="" width="56" height="56">
<div><strong>${esc(sub.name)}</strong> <span class="muted">@${esc(sub.username)}</span><br><span class="muted">ID <code>${esc(sub.userId)}</code> · Account created ${esc(
      fmtDate(snowflakeDate(sub.userId)),
    )}${sub.member === false ? ' · <strong>not in the server</strong>' : ''}</span><br><a href="https://discord.com/users/${esc(sub.userId)}" target="_blank" rel="noopener">Open in Discord</a></div>
<div class="right">${statusBadge(sub.status)}</div></div>
${answers(sub, form, true)}<h2>Respond</h2>${actions}</section>`,
  });
}

function snowflakeDate(id) {
  try {
    return new Date(Number((BigInt(id) >> 22n) + 1420070400000n)).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

function message(user, title, text, status = 200) {
  return { status, html: layout({ user, title, body: `<section class="page narrow center"><h1>${esc(title)}</h1><p class="lead">${md(text)}</p><a class="btn btn-ghost" href="/">Home</a></section>` }) };
}

module.exports = {
  esc,
  site,
  home,
  faq,
  rules,
  supportUs,
  privacy,
  formsHub,
  ageGuide,
  formPage,
  submitted,
  myList,
  myDetail,
  staffList,
  staffDetail,
  message,
};
