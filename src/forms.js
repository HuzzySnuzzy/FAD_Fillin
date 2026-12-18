'use strict';
// Every form the site offers. Each one asks up front for everything staff
// otherwise ask for one message at a time in the ticket.
//
// Field types: text, textarea, url, number, select, checkbox, file.
// showIf: { field, in: [...] } shows (and requires) a field only for those answers.

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const forms = [
  {
    id: 'artist',
    title: 'Verified Artist / Seller',
    color: 'magenta',
    blurb: 'Get the Verified Artist/Seller role so you can post price lists and art in more channels.',
    intro:
      'Staff need two things: proof that the social account is yours, and proof that the art is yours (a work file with its layers showing). Send it all here at once and a staff member can verify you in one go.',
    audience: 'member',
    approveRole: 'artist',
    aiChecklist: [
      'The profile link goes to an account where art is posted or advertised (a quiet or new account is fine).',
      'The profile screenshot shows that account while logged in (edit-profile button, settings or similar), and the username matches the link.',
      'At least 2 different finished pieces of art.',
      'A screenshot of a piece open in a drawing program with the layers panel visible and several layers. A progress shot without a layers panel does not count.',
      'The art in the layers screenshot matches the style of the finished pieces (no sign of reposted or AI-generated art).',
    ],
    fields: [
      {
        name: 'platform',
        label: 'Where do you post or advertise your art?',
        type: 'select',
        required: true,
        options: ['X / Twitter', 'Bluesky', 'FurAffinity', 'Instagram', 'Tumblr', 'DeviantArt', 'Toyhouse', 'Ko-fi', 'Personal website', 'Other'],
      },
      {
        name: 'profileUrl',
        label: 'Link to that profile',
        type: 'url',
        required: true,
        help: 'A quiet or new account is fine. It just has to be yours.',
      },
      {
        name: 'profileShot',
        label: 'Screenshot of that profile while you are logged in',
        type: 'file',
        required: true,
        maxFiles: 2,
        help: 'Show something only the owner sees, such as the "Edit profile" button or your settings menu, with the username visible.',
      },
      {
        name: 'artwork',
        label: 'Finished pieces of your art',
        type: 'file',
        required: true,
        minFiles: 2,
        maxFiles: 5,
        help: 'At least 2 different pieces, so staff can see your style.',
      },
      {
        name: 'layers',
        label: 'Screenshot of a piece open in your drawing program, with the layers panel showing',
        type: 'file',
        required: true,
        maxFiles: 3,
        help: 'Photoshop, Clip Studio, Procreate, Krita, ibisPaint… Open the layers panel so several layers are visible. A progress shot without layers is usually not enough.',
      },
      {
        name: 'priceList',
        label: 'Link to your price list or commission info',
        type: 'url',
        required: false,
      },
      {
        name: 'notes',
        label: 'Anything else staff should know?',
        type: 'textarea',
        required: false,
        max: 1000,
        help: 'For example: you mostly sell through Discord and can show proof of past commissions.',
      },
      {
        name: 'ownArt',
        label: 'All art I send here is my own work.',
        type: 'checkbox',
        required: true,
      },
    ],
  },
  {
    id: 'entry',
    title: 'Join request / Entry check',
    color: 'cyan',
    blurb: 'Was your join request held or declined? Answer the follow-up questions here.',
    intro:
      'When a join request needs a closer look, staff usually follow up with the same questions. Answer them here and a staff member can look at everything at once.',
    audience: 'anyone',
    aiChecklist: [
      'Says exactly where they found the server; if a friend invited them, gives that friend\'s username.',
      'Where they found it is one of FAD\'s official advertising places (see official_ad_places). If it is anywhere else (for example TikTok), flag it so staff ask them where exactly they saw FAD.',
      'Age is 18 or older and nothing in the answers contradicts it.',
      'The "about yourself" answer is a genuine, personal answer rather than filler.',
      'Agrees to the rules.',
    ],
    fields: [
      {
        name: 'foundVia',
        label: 'Where did you find us?',
        type: 'select',
        required: true,
        options: ['Invited by a friend', 'A Discord server list', 'A furry or art website', 'Another Discord server', 'Social media', 'Somewhere else'],
      },
      {
        name: 'invitedBy',
        label: 'Discord username of the person who invited you',
        type: 'text',
        required: true,
        max: 64,
        showIf: { field: 'foundVia', in: ['Invited by a friend'] },
        help: 'Their username (not display name), for example @someone. Staff check that they are a member.',
      },
      {
        name: 'foundDetails',
        label: 'Where exactly?',
        type: 'text',
        required: true,
        max: 200,
        showIf: { field: 'foundVia', in: ['A Discord server list', 'A furry or art website', 'Another Discord server', 'Social media', 'Somewhere else'] },
        help: 'The name of the site, server or account where you saw us.',
      },
      {
        name: 'age',
        label: 'How old are you?',
        type: 'number',
        required: true,
        min: 18,
        max: 120,
        help: 'Furries After Dark is 18+ only.',
      },
      {
        name: 'about',
        label: 'Tell us about yourself',
        type: 'textarea',
        required: true,
        min: 40,
        max: 1500,
        help: 'Hobbies, your fursona, what you are looking for in the community. A couple of sentences is great.',
      },
      {
        name: 'otherAccounts',
        label: 'Were you in the server before on another account?',
        type: 'text',
        required: false,
        max: 200,
        help: 'If yes, which username.',
      },
      {
        name: 'rules',
        label: 'I have read the rules and agree to follow them.',
        type: 'checkbox',
        required: true,
      },
    ],
  },
  {
    id: 'age',
    title: 'Age verification',
    color: 'yellow',
    blurb: 'Get the 18+ Verified role. Private: only staff see it, and the pictures are deleted as soon as staff decide.',
    intro:
      'Only staff can see this ticket. Your pictures are never posted to Discord or shown to any AI, and they are deleted from the website as soon as staff approve or deny it.',
    audience: 'member',
    sensitive: true,
    approveRole: 'age',
    fields: [
      {
        name: 'idPhoto',
        label: 'Photo of an ID showing only your date of birth and photo',
        type: 'file',
        required: true,
        maxFiles: 2,
        help: 'Cover everything else (name, address, ID number, barcode) with paper or by editing the picture. Staff only need your date of birth and face.',
      },
      {
        name: 'selfie',
        label: 'Selfie holding that ID next to a paper with your Discord username and today\'s date',
        type: 'file',
        required: true,
        maxFiles: 2,
        help: 'Handwritten is fine. This shows the ID is yours.',
      },
      {
        name: 'consent',
        label: 'I understand staff will look at these pictures to check my age, and that they are deleted once staff decide.',
        type: 'checkbox',
        required: true,
      },
    ],
  },
  {
    id: 'support',
    title: 'General support',
    color: 'cyan',
    blurb: 'Questions, problems or concerns about the server.',
    intro: 'Tell staff what is going on. Screenshots and message links help a lot.',
    audience: 'member',
    support: true,
    aiChecklist: [
      'Clear what the member needs or what happened.',
      'For reports: who is involved, and evidence (message links or screenshots).',
    ],
    fields: [
      {
        name: 'topic',
        label: 'What is it about?',
        type: 'select',
        required: true,
        options: ['A question', 'Report a member', 'Roles or channels', 'A bot is not working', 'Something else'],
      },
      {
        name: 'who',
        label: 'Username(s) of the member(s) involved',
        type: 'text',
        required: true,
        max: 300,
        showIf: { field: 'topic', in: ['Report a member'] },
      },
      { name: 'details', label: 'What happened, or what do you need?', type: 'textarea', required: true, min: 20, max: 3000 },
      {
        name: 'links',
        label: 'Message links (optional)',
        type: 'textarea',
        required: false,
        max: 1500,
        help: 'Right-click a message, then Copy Message Link. One per line.',
      },
      { name: 'screenshots', label: 'Screenshots (optional)', type: 'file', required: false, maxFiles: 5 },
    ],
  },
  {
    id: 'minecraft',
    title: 'Minecraft support',
    color: 'yellow',
    blurb: 'Help with the FAD Minecraft server: whitelist, lost items, griefing, bugs.',
    intro: 'Add your Minecraft username and where it happened so staff can look it up right away.',
    audience: 'member',
    support: true,
    aiChecklist: [
      'A valid Minecraft username and edition.',
      'For lost items, griefing or bugs: coordinates, dimension and roughly when it happened.',
      'Clear what happened and what the member wants staff to do.',
    ],
    fields: [
      {
        name: 'mcName',
        label: 'Minecraft username',
        type: 'text',
        required: true,
        pattern: '^\\.?[A-Za-z0-9_]{3,16}$',
        patternHelp: '3 to 16 letters, numbers or underscores.',
      },
      { name: 'edition', label: 'Edition', type: 'select', required: true, options: ['Java', 'Bedrock'] },
      {
        name: 'topic',
        label: 'What is it about?',
        type: 'select',
        required: true,
        options: ['Whitelist / cannot join', 'Lost items or death', 'Griefing or theft', 'Bug', 'Report a player', 'Something else'],
      },
      {
        name: 'coords',
        label: 'Coordinates and dimension',
        type: 'text',
        required: false,
        max: 120,
        help: 'Press F3 on Java. Example: 120 / 64 / -340 in the Overworld.',
        showIf: { field: 'topic', in: ['Lost items or death', 'Griefing or theft', 'Bug'] },
      },
      {
        name: 'when',
        label: 'Roughly when did it happen? (date, time and your time zone)',
        type: 'text',
        required: false,
        max: 120,
      },
      { name: 'details', label: 'What happened?', type: 'textarea', required: true, min: 20, max: 3000 },
      { name: 'screenshots', label: 'Screenshots (optional)', type: 'file', required: false, maxFiles: 5 },
    ],
  },
  {
    id: 'leadership',
    title: 'Talk to the leadership team',
    color: 'magenta',
    blurb: 'Serious or sensitive concerns, or complaints about staff. Only leadership can read these.',
    intro:
      'Only the leadership team can see what you send here, not regular staff. For general help or complaints about members, please use General support instead.',
    audience: 'member',
    leadership: true,
    aiChecklist: ['Clear what the concern is and who is involved.'],
    fields: [
      { name: 'subject', label: 'Subject', type: 'text', required: true, max: 120 },
      {
        name: 'involved',
        label: 'Who is involved? (optional)',
        type: 'text',
        required: false,
        max: 300,
      },
      { name: 'details', label: 'What happened?', type: 'textarea', required: true, min: 30, max: 5000 },
      { name: 'evidence', label: 'Screenshots (optional)', type: 'file', required: false, maxFiles: 8 },
    ],
  },
];

const byId = (id) => forms.find((f) => f.id === id);

function isShown(field, values) {
  if (!field.showIf) return true;
  return field.showIf.in.includes(values[field.showIf.field]);
}

// Checks a submission against its form. `values` holds text answers, `files`
// maps a file field's name to its uploaded files. Returns { errors, clean }.
function validate(form, values, files) {
  const errors = {};
  const clean = {};
  for (const field of form.fields) {
    if (!isShown(field, values)) continue;
    const label = field.label;
    if (field.type === 'file') {
      const list = files[field.name] || [];
      const min = field.minFiles || (field.required ? 1 : 0);
      if (list.length < min) {
        errors[field.name] = min === 1 ? 'Please add a picture here.' : `Please add at least ${min} pictures here.`;
      } else if (field.maxFiles && list.length > field.maxFiles) {
        errors[field.name] = `At most ${field.maxFiles} pictures here.`;
      }
      continue;
    }
    if (field.type === 'checkbox') {
      const on = values[field.name] === 'on' || values[field.name] === 'true';
      if (field.required && !on) errors[field.name] = 'Please tick this box.';
      clean[field.name] = on;
      continue;
    }

    const raw = String(values[field.name] ?? '').trim();
    if (!raw) {
      if (field.required) errors[field.name] = 'This one is required.';
      continue;
    }
    if (field.type === 'number') {
      const n = Number(raw);
      if (!Number.isInteger(n)) errors[field.name] = 'Please enter a whole number.';
      else if (field.min !== undefined && n < field.min) errors[field.name] = `Must be at least ${field.min}.`;
      else if (field.max !== undefined && n > field.max) errors[field.name] = `Must be at most ${field.max}.`;
      else clean[field.name] = n;
      continue;
    }
    if (field.type === 'select' && !field.options.includes(raw)) {
      errors[field.name] = 'Please pick one of the options.';
      continue;
    }
    if (field.type === 'url') {
      let ok = false;
      try {
        const u = new URL(raw.includes('://') ? raw : `https://${raw}`);
        ok = ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.');
        if (ok) {
          clean[field.name] = u.toString();
          continue;
        }
      } catch {
        // falls through to the error below
      }
      errors[field.name] = 'Please paste a full link, like https://x.com/yourname.';
      continue;
    }
    if (field.min && raw.length < field.min) {
      errors[field.name] = `A bit more detail please (at least ${field.min} characters, you have ${raw.length}).`;
      continue;
    }
    if (field.max && raw.length > field.max) {
      errors[field.name] = `Too long: at most ${field.max} characters.`;
      continue;
    }
    if (field.pattern && !new RegExp(field.pattern).test(raw)) {
      errors[field.name] = field.patternHelp || `That doesn't look right for "${label}".`;
      continue;
    }
    clean[field.name] = raw;
  }
  return { errors, clean };
}

module.exports = { forms, byId, validate, isShown, IMAGE_TYPES };
