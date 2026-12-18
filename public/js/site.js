// Small progressive enhancements. Every form also works without JavaScript.
(function () {
  'use strict';

  // Mobile menu
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  // Copy buttons
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const el = document.querySelector(btn.dataset.copy);
      try {
        await navigator.clipboard.writeText(el.textContent.trim());
        btn.textContent = 'Copied!';
        setTimeout(() => (btn.textContent = 'Copy'), 1600);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(el);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      }
    });
  });

  // Fields that only show for some answers ("Who invited you?" for "Invited by a friend")
  const conditional = document.querySelectorAll('[data-show-field]');
  function updateConditional() {
    conditional.forEach((wrap) => {
      const source = document.querySelector(`[name="${wrap.dataset.showField}"]`);
      const show = source && JSON.parse(wrap.dataset.showIn).includes(source.value);
      wrap.hidden = !show;
      wrap.querySelectorAll('input, select, textarea').forEach((input) => {
        input.disabled = !show;
      });
    });
  }
  if (conditional.length) {
    document.querySelectorAll('select').forEach((s) => s.addEventListener('change', updateConditional));
    updateConditional();
  }

  // Character counters on long answers
  document.querySelectorAll('.counter').forEach((counter) => {
    const area = document.getElementById(counter.dataset.for);
    const min = Number(area.dataset.min || 0);
    const update = () => {
      const n = area.value.trim().length;
      counter.textContent = min && n < min ? `${n} / at least ${min}` : `${n} / ${area.maxLength}`;
      counter.classList.toggle('short', Boolean(min && n < min));
    };
    area.addEventListener('input', update);
    update();
  });

  // Cards lean toward the cursor and catch the light (mouse only, and not if reduced motion is on).
  if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.card').forEach((card) => {
      let frame = 0;
      card.addEventListener('pointermove', (e) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const r = card.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          const strength = Math.max(3, Math.min(9, 2400 / r.width)); // big cards tilt less
          card.classList.add('tilting');
          card.style.setProperty('--rx', `${((0.5 - y) * strength).toFixed(2)}deg`);
          card.style.setProperty('--ry', `${((x - 0.5) * strength).toFixed(2)}deg`);
          card.style.setProperty('--lift', '-4px');
          card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
          card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
          card.style.setProperty('--sx', `${(x * 100).toFixed(1)}%`);
          card.style.setProperty('--sy', `${(y * 100).toFixed(1)}%`);
        });
      });
      card.addEventListener('pointerleave', () => {
        cancelAnimationFrame(frame);
        card.classList.remove('tilting');
        for (const v of ['--rx', '--ry', '--lift']) card.style.removeProperty(v);
      });
    });
  }

  // Copy a ready-made message
  document.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyText);
        btn.textContent = 'Copied!';
        setTimeout(() => (btn.textContent = 'Copy'), 1600);
      } catch {
        prompt('Copy this message:', btn.dataset.copyText);
      }
    });
  });

  // Picture pickers: drag & drop, previews, and adding more pictures instead of replacing them.
  const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const pickers = [];
  let lastPicker = null;
  document.querySelectorAll('.drop').forEach((drop) => {
    const input = drop.querySelector('input[type=file]');
    const previews = drop.querySelector('.previews');
    const max = Number(drop.dataset.max || 1);
    const maxMb = Number(drop.closest('form').dataset.maxMb || 8);
    let files = [];

    function render() {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      input.files = dt.files;
      previews.replaceChildren(
        ...files.map((f, i) => {
          const fig = document.createElement('figure');
          const img = document.createElement('img');
          img.src = URL.createObjectURL(f);
          img.alt = '';
          const cap = document.createElement('figcaption');
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn btn-ghost btn-sm';
          remove.textContent = 'Remove';
          remove.setAttribute('aria-label', `Remove ${f.name}`);
          remove.addEventListener('click', (e) => {
            e.preventDefault();
            files.splice(i, 1);
            render();
          });
          cap.textContent = f.name;
          fig.append(img, cap, remove);
          return fig;
        }),
      );
    }

    function add(list) {
      const problems = [];
      for (const f of list) {
        if (!ALLOWED.includes(f.type)) problems.push(`${f.name} is not a PNG, JPG, WebP or GIF.`);
        else if (f.size > maxMb * 1024 * 1024) problems.push(`${f.name} is bigger than ${maxMb} MB.`);
        else if (files.length >= max) problems.push(`Only ${max} picture${max === 1 ? '' : 's'} here.`);
        else if (max === 1) files = [f];
        else files.push(f);
      }
      render();
      if (problems.length) alert([...new Set(problems)].join('\n'));
    }

    if (typeof DataTransfer === 'undefined') return; // very old browsers: plain file input
    input.addEventListener('change', () => add([...input.files]));
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, () => drop.classList.add('over')));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      add([...e.dataTransfer.files]);
    });
    const picker = { drop, add, room: () => max - files.length };
    pickers.push(picker);
    ['pointerenter', 'focusin', 'click'].forEach((t) => drop.addEventListener(t, () => (lastPicker = picker)));
  });

  // Paste screenshots with Ctrl+V / Cmd+V. They go to the picture box you last used or
  // pointed at, else the one in the form you're typing in, else the first one with room.
  if (pickers.length) {
    document.addEventListener('paste', (e) => {
      const images = [...(e.clipboardData?.items || [])]
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter(Boolean);
      if (!images.length) return; // normal text paste
      e.preventDefault();
      const visible = pickers.filter((p) => p.drop.offsetParent !== null);
      const form = document.activeElement && document.activeElement.closest && document.activeElement.closest('form');
      const target =
        (lastPicker && visible.includes(lastPicker) && lastPicker) ||
        (form && visible.find((p) => form.contains(p.drop))) ||
        visible.find((p) => p.room() > 0) ||
        visible[0];
      if (!target) return;
      const stamp = Date.now();
      target.add(images.map((f, i) => new File([f], `pasted-${stamp}${images.length > 1 ? `-${i + 1}` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
      target.drop.classList.add('pasted');
      setTimeout(() => target.drop.classList.remove('pasted'), 700);
      target.drop.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  // Confirm buttons ("Close my ticket?")
  document.querySelectorAll('[data-confirm]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (!confirm(btn.dataset.confirm)) e.preventDefault();
    });
  });

  // Staff: put Claude's suggested reply in the message box
  const note = document.getElementById('f-note');
  document.querySelectorAll('[data-use-reply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      note.value = btn.dataset.useReply;
      note.focus();
      note.scrollIntoView({ block: 'center' });
    });
  });

  // Staff: ask Claude for a draft
  document.querySelectorAll('[data-ai-draft]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const form = btn.closest('form');
      const hint = document.getElementById('f-hint');
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Claude is writing…';
      try {
        const res = await fetch(btn.dataset.aiDraft, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ _csrf: form.querySelector('[name=_csrf]').value, hint: hint ? hint.value : '' }),
        });
        const data = await res.json();
        if (data.text) {
          note.value = data.text;
          note.focus();
        } else alert(data.error || 'Claude could not write a draft.');
      } catch {
        alert('Claude could not write a draft right now.');
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
  });

  // Ticket pages: show new messages without a manual reload.
  const threadEl = document.querySelector('[data-poll]');
  if (threadEl) {
    let stamp = threadEl.dataset.stamp || null;
    const busy = () =>
      [...document.querySelectorAll('textarea, input[type=text]')].some((el) => el.value.trim()) ||
      [...document.querySelectorAll('input[type=file]')].some((el) => el.files && el.files.length);
    const check = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(threadEl.dataset.poll, { cache: 'no-store' });
        if (!res.ok) return;
        const { stamp: now } = await res.json();
        if (stamp && now !== stamp) {
          if (!busy()) location.reload();
          else if (!document.querySelector('.new-banner')) {
            const b = document.createElement('button');
            b.className = 'new-banner btn btn-primary btn-sm';
            b.textContent = 'New activity: reload';
            b.addEventListener('click', () => location.reload());
            document.body.append(b);
          }
        }
        stamp = now;
      } catch {
        // offline for a moment; try again next time
      }
    };
    check();
    setInterval(check, Number(threadEl.dataset.every || 15000));
  }

  // "Uploading…" and no double submits
  document.querySelectorAll('form.fill').forEach((form) => {
    form.addEventListener('submit', (e) => {
      if (form.dataset.sent) {
        e.preventDefault();
        return;
      }
      form.dataset.sent = '1';
      const sending = form.querySelector('.sending');
      if (sending) sending.hidden = false;
      // Disable after the browser has read the clicked button's value.
      setTimeout(() => form.querySelectorAll('button').forEach((b) => (b.disabled = true)), 0);
    });
  });
})();
