/* Six short steps. No forms, no jargon, and the character comes alive as soon
   as it lands so the point of the product is obvious before step four. */
window.P = window.P || {};

P.onboarding = (function () {
  let step = 0;
  let pending = null;       // {dataURL, aspect, width, height}
  const TOTAL = 6;
  let onDone = null;

  function init(opts) {
    onDone = opts.onDone;

    buildDots();
    goto(0);

    document.querySelectorAll('[data-next]').forEach(b =>
      b.addEventListener('click', () => goto(step + 1)));
    document.querySelectorAll('[data-goto]').forEach(b =>
      b.addEventListener('click', () => goto(parseInt(b.dataset.goto, 10))));

    setupUpload();
    setupChoices();

    document.getElementById('use-char').addEventListener('click', () => goto(3));
    document.getElementById('ob-finish').addEventListener('click', finish);

    P.preview.mount({
      img: document.getElementById('preview-img'),
      motion: document.getElementById('preview-motion'),
      shadow: document.getElementById('preview-shadow')
    });
  }

  function buildDots() {
    const wrap = document.getElementById('ob-dots');
    wrap.innerHTML = '';
    for (let i = 0; i < TOTAL; i++) wrap.appendChild(document.createElement('i'));
  }

  function goto(n) {
    if (n < 0 || n >= TOTAL) return;
    // Step 3 (preview) is only reachable once something has been uploaded.
    if (n === 2 && !pending) n = 1;

    const cur = document.querySelector('.ob-step.active');
    if (cur) { cur.classList.remove('active'); cur.classList.add('leaving'); setTimeout(() => cur.classList.remove('leaving'), 400); }

    step = n;
    const next = document.querySelector(`.ob-step[data-step="${n}"]`);
    if (next) requestAnimationFrame(() => next.classList.add('active'));

    document.querySelectorAll('#ob-dots i').forEach((d, i) => d.classList.toggle('on', i === n));

    // Focus the name field the moment the first step lands.
    if (n === 0) setTimeout(() => { const el = document.getElementById('ob-name'); if (el) el.focus(); }, 380);

    if (n === 2 && pending) {
      P.preview.setImage(pending.dataURL, 120);
      P.preview.config({ intensity: 'low', idle: 'breathing', emotion: 'neutral', enabled: true });
      setTimeout(() => P.preview.play('popIn'), 120);
      setTimeout(() => P.preview.play('bounce', 0.9), 900);
    }
  }

  /* ------------------------------------------------------------------ upload */

  function setupUpload() {
    const drop = document.getElementById('drop');
    const file = document.getElementById('file');
    const err = document.getElementById('drop-error');
    const warn = document.getElementById('drop-warn');

    drop.addEventListener('click', () => file.click());
    file.addEventListener('change', () => { if (file.files[0]) handle(file.files[0]); });

    ['dragenter', 'dragover'].forEach(t =>
      drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t =>
      drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));

    drop.addEventListener('drop', e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handle(f);
    });

    // Dropping anywhere in the window during step 2 should work too.
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => {
      e.preventDefault();
      if (step !== 1) return;
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handle(f);
    });

    async function handle(f) {
      err.textContent = ''; warn.textContent = '';
      if (!/image\//.test(f.type)) { err.textContent = 'That doesn’t look like an image.'; return; }
      if (f.size > 40 * 1024 * 1024) { err.textContent = 'That file is enormous — try one under 40 MB.'; return; }
      try {
        const res = await P.alphaBounds.process(f);
        pending = res;
        if (res.warning) warn.textContent = res.warning;
        goto(2);
      } catch (e) {
        err.textContent = e.message || 'Could not read that file.';
      }
    }
  }

  /* ----------------------------------------------------------------- choices */

  function setupChoices() {
    const freq = document.getElementById('ob-freq');
    freq.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      freq.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
    }));

    ['ob-water', 'ob-move'].forEach(id => {
      const t = document.getElementById(id);
      t.addEventListener('click', () => t.classList.toggle('on'));
    });
  }

  /* ------------------------------------------------------------------ finish */

  async function finish() {
    const btn = document.getElementById('ob-finish');
    btn.disabled = true;
    btn.textContent = 'Setting up…';
    try {
      const dayEnd = document.getElementById('ob-dayend').value || '22:30';
      const freqBtn = document.querySelector('#ob-freq button.on');
      const freq = freqBtn ? parseInt(freqBtn.dataset.v, 10) : 180;
      const water = document.getElementById('ob-water').classList.contains('on');
      const move = document.getElementById('ob-move').classList.contains('on');
      const userName = (document.getElementById('ob-name').value || '').trim().slice(0, 24);

      await onDone({ pending, dayEnd, freq, water, move, userName });
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      btn.textContent = 'Start';
    }
  }

  return { init, goto, get pending() { return pending; } };
})();
