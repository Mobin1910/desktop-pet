/* Settings. Built in JS so every control is bound to state in one place and
   nothing can drift out of sync with the pet. */
window.P = window.P || {};

P.settings = (function () {
  let state = null;
  let launchAtLogin = false;
  let save = null;          // injected by main.js
  let saveRuntime = null;
  const E = P.util.escapeHTML;
  const T = P.time;

  function init(opts) {
    state = opts.state;
    launchAtLogin = opts.launchAtLogin;
    save = opts.save;
    saveRuntime = opts.saveRuntime || opts.save;

    document.getElementById('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-pane]');
      if (!b) return;
      document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
      showPane(b.dataset.pane);
    });

    render();
    showPane('pet');
  }

  function setState(next) { state = next; render(); }

  function showPane(name) {
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === name));
  }

  /* ------------------------------------------------------------- rendering */

  function render() {
    const keep = document.querySelector('.pane.on');
    const active = keep ? keep.dataset.pane : 'pet';

    const ch = state.character, a = ch.animation, p = state.preferences;
    const panes = document.getElementById('panes');

    panes.innerHTML = `
      ${pane('pet', `
        ${group('Character', card(`
          <div class="char-strip">
            <div class="char-thumb">${ch.id ? `<img src="petasset://character/${E(ch.id)}.png?v=${ch.version || 1}" alt="">` : '<span style="color:var(--faint);font-size:11px">none</span>'}</div>
            <div class="rl" style="flex:1">
              <b>${E(ch.displayName || 'Your character')}</b>
              <span>Switching character never touches your tasks or settings.</span>
            </div>
          </div>
          ${petStrip(state)}
          <div style="padding: 0 14px 14px">
            <div class="drop drop-compact" id="replace-drop">
              <div class="icon">🖼️</div>
              <div class="main">+ Upload new pet</div>
              <div class="hint">drop a PNG here, or click to browse</div>
            </div>
            <input type="file" id="replace-file" accept="image/png,image/webp,image/gif,image/jpeg" class="hidden">
            <div id="replace-msg" style="font-size:12px;margin-top:9px;min-height:1em"></div>
          </div>
        `))}

        ${group('Personality', card(`
          <div style="padding:13px 14px 4px;color:var(--faint);font-size:11.5px;line-height:1.45">
            Same pet, same nudges — completely different voice. Every reminder,
            reaction, treat verdict and yelp when you drop it changes with this.
          </div>
          ${row('What should I call you?', 'Used in greetings, sign-offs and the odd nudge. Leave blank to stay anonymous.',
            `<input type="text" id="username" maxlength="24" placeholder="your name"
                    value="${E(p.userName || '')}" style="width:150px">`)}
          <div class="tones" id="tones">
            ${P.voice.list().map(t => `
              <button class="tone ${(p.tone || 'warm') === t.key ? 'on' : ''}" data-tone="${E(t.key)}">
                <span class="tname">${E(t.label)}${t.satirical ? '<i class="tflag">satire</i>' : ''}</span>
                <span class="tblurb">${E(t.blurb)}${P.pets.builtinIdFor(t.key) ? ' Comes with its own face.' : ''}</span>
                <span class="tsample">${E(P.voice.sample(t.key))}</span>
              </button>`).join('')}
          </div>
          <div style="padding:4px 14px 14px;display:flex;gap:8px;align-items:center">
            <button class="btn tiny" id="tone-try">Hear it on the pet</button>
            <span class="mini" style="color:var(--faint)">fires a real reminder in this voice</span>
          </div>
        `))}

        ${group('How to play with it', card(`
          ${row('Click', 'Pet it. It reacts and shows how it feels.', '<span class="mini" style="color:var(--faint)">delight only</span>')}
          ${row('Right-click', 'Offer it a random treat.', '<span class="mini" style="color:var(--faint)">no hunger, no guilt</span>')}
          ${row('Double-click', 'Open today’s checklist.', '<span class="mini" style="color:var(--faint)">⌘⌥P too</span>')}
          ${row('Drag', 'It dangles and swings. Drop it gently.', '<span class="mini" style="color:var(--faint)">it has feelings</span>')}
        `))}

        ${group('Size &amp; place', card(`
          ${row('Size', 'How much of the screen the pet takes up.', `
            <div class="range-wrap">
              <span class="ends">S</span>
              <input type="range" id="size" min="64" max="260" step="2" value="${Number(ch.size) || 140}">
              <span class="ends">L</span>
              <span class="range-val" id="size-val">${Number(ch.size) || 140}px</span>
            </div>`)}
          ${row('Position', 'Drag the pet anywhere — this just jumps it to a corner.', `
            <div class="corners" id="corners">
              <button data-c="top-left">Top left</button>
              <button data-c="top-right">Top right</button>
              <button data-c="bottom-left">Bottom left</button>
              <button data-c="bottom-right">Bottom right</button>
            </div>`)}
        `))}

        ${group('Motion', card(`
          ${row('Animation', 'Turn all movement off if you prefer it perfectly still.', toggle('anim-enabled', a.enabled !== false))}
          ${row('Intensity', 'Still ← → Lively. Low is the default for a reason.', seg('intensity', [
            ['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']
          ], a.intensity || 'low'))}
          ${row('Idle animation', 'What it does while you work.',
            select('idle', P.presets.catalog.idle, a.idle || 'breathing') +
            `<button class="btn tiny" data-preview="idle">Try</button>`)}
          ${row('Attention animation', 'When it wants to tell you something.',
            select('attention', P.presets.catalog.attention, a.attention || 'bounce') +
            `<button class="btn tiny" data-preview="attention">Try</button>`)}
          ${row('Celebration', 'When you finish something worth marking.',
            select('celebration', P.presets.catalog.celebration, a.celebration || 'jump') +
            `<button class="btn tiny" data-preview="celebration">Try</button>`)}
          ${row('Gravity', 'It stands on the bottom of the screen and falls if dropped.', toggle('gravity', p.gravity !== false))}
          ${row('Wander', 'It hops along the floor now and then.', toggle('wander', p.wander !== false))}
          ${row('Quieten when idle', 'Wind the animation down if you step away. Off by default — it stays alive.', toggle('reduce', !!p.reduceWhenIdle))}
          ${row('Mirror horizontally', 'Flip the artwork if it faces the wrong way.', toggle('flip', !!a.flip))}
          ${row('Contact shadow', 'A soft shadow under the character.', toggle('shadow', p.showShadow !== false))}
        `))}
      `)}

      ${pane('checkins', `
        ${group('Task check-ins', card(`
          ${row('Morning check-in', 'One prompt a day asking what you want to get done.', toggle('morning', p.morningCheckinEnabled !== false))}
          ${row('Check-in frequency', 'How often I ask how it’s going.', seg('freq', [
            ['120', 'Every 2h'], ['180', 'Every 3h'], ['300', 'Twice a day'], ['0', 'Never']
          ], String(p.checkInFrequencyMinutes || 180)))}
        `))}
        ${group('When I’m allowed to speak', card(`
          ${row('Active hours', 'Outside these hours I stay quiet.', `
            <input type="time" id="active-start" value="${E(p.activeHoursStart || '09:00')}">
            <span style="color:var(--faint)">to</span>
            <input type="time" id="active-end" value="${E(p.activeHoursEnd || '21:00')}">`)}
          ${row('Quiet hours', 'Enforce the active-hours window.', toggle('quiet', p.quietHoursEnabled !== false))}
          ${row('Most interruptions per hour', 'A hard ceiling. I will never exceed it.',
            `<input type="number" id="max-int" min="1" max="8" value="${Number(p.maxInterruptionsPerHour) || 3}">`)}
          ${row('Minimum gap', 'Minutes of silence between any two interruptions.',
            `<input type="number" id="min-gap" min="5" max="120" step="5" value="${Number(p.minMinutesBetweenInterruptions) || 20}">`)}
          ${row('Snooze length', 'How long “Later” buys you.',
            `<input type="number" id="snooze" min="5" max="120" step="5" value="${Number(p.snoozeMinutes) || 15}">`)}
          ${row('Keep messages on screen for', 'Seconds before anything the pet says packs up by itself. Click a message to dismiss it sooner.',
            `<input type="number" id="dwell" min="3" max="300" step="5" value="${p.messageSeconds == null ? 45 : Number(p.messageSeconds)}">`)}
        `))}
      `)}

      ${pane('wellbeing', `
        ${group('Recurring reminders', card(
          (state.wellbeing || []).map(remRow).join('') || '<div class="row"><div class="rl"><span>Nothing set up yet.</span></div></div>'
        ))}
        ${group('Add your own', card(`
          <div class="rem-row">
            <input type="text" id="new-rem-title" placeholder="e.g. Stretch your shoulders" style="flex:1 1 190px">
            <span class="mini">every</span>
            <input type="number" id="new-rem-every" min="10" max="480" step="10" value="90">
            <span class="mini">min, from</span>
            <input type="time" id="new-rem-from" value="10:00">
            <span class="mini">to</span>
            <input type="time" id="new-rem-to" value="18:00">
            <button class="btn" id="add-rem">Add</button>
          </div>
        `))}
      `)}

      ${pane('routine', `
        ${group('Your day', card(`
          ${row('My day ends at', 'I’ll run a short review just before this.',
            `<input type="time" id="day-end" value="${E(p.dayEndTime || '22:30')}">`)}
          ${row('Carry unfinished tasks forward', 'Anything left moves to tomorrow automatically.', toggle('carry', p.carryForwardEnabled !== false))}
        `))}
        ${group('Housekeeping', card(`
          ${row('Tasks left untouched for over ' + P.tasks_STALE + ' days', 'They quietly leave the list so a backlog can never build up. Nothing is deleted from your data file.', '<span class="mini" style="color:var(--faint)">automatic</span>')}
        `))}
      `)}

      ${pane('special', `
        ${group('Friday', card(`
          ${row('Friday mode', 'A short recap and a celebration on Friday afternoon.', toggle('friday', p.fridayMode !== false))}
        `))}
        ${group('Payday', card(`
          <div style="padding:13px 14px 6px">
            <b style="font-size:13.5px;font-weight:530">Salary day</b>
            <div style="color:var(--faint);font-size:11.5px;margin-top:2px;line-height:1.4">
              Pick the day of the month you get paid. If it lands on a weekend
              I’ll celebrate the Friday before.
            </div>
          </div>
          ${dayGrid(Number(p.salaryDay) || 0)}
          <div style="padding:2px 14px 14px;font-size:11.5px;color:var(--dim)" id="salary-next"></div>
        `))}
      `)}

      ${pane('behaviour', `
        ${group('Right now', card(`
          ${row('Pause reminders for today', 'Everything resets tomorrow morning.',
            `<button class="btn" id="pause-today">${state.runtime && state.runtime.pausedForDay === T.dayKey() ? 'Paused ✓' : 'Pause'}</button>`)}
          ${row('I’m busy', 'Hold everything until you switch it off.', toggle('busy', !!(state.runtime && state.runtime.busyMode)))}
        `))}
        ${group('Being present', card(`
          ${row('Slide away when ignored', 'Minutes untouched before the pet leaves the screen. It slides back whenever it has something to say. 0 keeps it there always.',
            `<input type="number" id="autohide" min="0" max="120" value="${p.autoHideMinutes == null ? 2 : Number(p.autoHideMinutes)}">`)}
        `))}

        ${group('System', card(`
          ${row('Start with my computer', 'The pet comes back after a restart.', toggle('launch', launchAtLogin))}
          ${row('Stay above other windows', 'Turn off to let other apps cover the pet.', toggle('ontop', p.alwaysOnTop !== false))}
          ${row('Native notifications', 'Only used as a fallback when the pet is hidden.', toggle('native', !!p.nativeNotifications))}
        `))}
        ${group('Data', card(`
          ${row('Everything stays on this Mac', 'No account, no server, no sync. Tasks live in a plain JSON file.',
            '<span class="mini" style="color:var(--ok)">local only</span>')}
        `))}
      `)}
    `;

    bind();
    showPane(active);
  }

  /* ------------------------------------------------------------- fragments */

  const pane = (name, inner) => `<div class="pane" data-pane="${name}">${inner}</div>`;
  const group = (title, inner) => `<div class="group"><h3>${title}</h3>${inner}</div>`;
  const card = (inner) => `<div class="card">${inner}</div>`;
  const row = (label, sub, control) =>
    `<div class="row"><div class="rl"><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</div><div class="rr">${control}</div></div>`;
  const toggle = (id, on) => `<div class="toggle ${on ? 'on' : ''}" id="${id}"></div>`;
  const seg = (id, opts, cur) =>
    `<div class="seg" id="${id}">${opts.map(([v, l]) =>
      `<button data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const select = (id, opts, cur) =>
    `<select id="${id}">${opts.map(o =>
      `<option value="${o}" ${o === cur ? 'selected' : ''}>${labelise(o)}</option>`).join('')}</select>`;

  function labelise(k) {
    return String(k).replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).trim();
  }

  /* Recent pets: a row of thumbnails, active one ringed. Deliberately small —
     this is a history, not a collection manager. */
  function petStrip(st) {
    const pets = P.pets.list(st);
    if (!pets.length) return '';
    const active = P.pets.activeId(st);
    return `<div class="petstrip">
      <div class="pslabel">Recent pets</div>
      <div class="psrow">
        ${pets.map(pt => `
          <div class="pspet ${pt.id === active ? 'on' : ''}" data-pet="${E(pt.id)}"
               title="${pt.id === active ? 'Current pet' : 'Switch to this pet'}">
            <img src="petasset://character/${E(pt.id)}.png?v=${E(String(pt.addedAt || 1))}" alt="">
            <button class="psx" data-rmpet="${E(pt.id)}" title="Remove from recent">×</button>
          </div>`).join('')}
      </div>
    </div>`;
  }

  /* A month grid rather than a number field — payday is a date you recognise
     on sight, not a figure you type. */
  function dayGrid(current) {
    let cells = '';
    for (let d = 1; d <= 31; d++) {
      const isLast = d === 31;
      cells += `<button data-d="${d}" class="${current === d ? 'on' : ''}${isLast ? ' wide' : ''}"
                  title="${isLast ? 'Last day of the month' : ''}">${isLast ? 'Last' : d}</button>`;
    }
    return `<div style="padding:0 14px 10px">
      <div class="daygrid" id="salary-grid">${cells}</div>
      <button class="btn tiny ${current === 0 ? 'primary' : 'ghost'}" id="salary-off"
              style="margin-top:9px">${current === 0 ? 'Payday is off' : 'Turn payday off'}</button>
    </div>`;
  }

  function remRow(r) {
    return `<div class="rem-row" data-rem="${E(r.id)}">
      <span class="name">${E(r.title)} ${E(r.emoji || '')}</span>
      <span class="mini">every</span>
      <input type="number" data-f="everyMinutes" min="10" max="480" step="5" value="${Number(r.everyMinutes) || 60}">
      <span class="mini">min,</span>
      <input type="time" data-f="from" value="${E(r.from || '10:00')}">
      <span class="mini">–</span>
      <input type="time" data-f="to" value="${E(r.to || '18:00')}">
      <button class="btn tiny" data-try="${E(r.id)}">Try</button>
      <div class="toggle ${r.enabled ? 'on' : ''}" data-f="enabled"></div>
      ${['water', 'movement', 'eyes'].indexOf(r.type) === -1
        ? `<button class="btn tiny danger" data-del="${E(r.id)}">Remove</button>` : ''}
    </div>`;
  }

  /* --------------------------------------------------------------- binding */

  function bind() {
    const ch = state.character, a = ch.animation, p = state.preferences;

    /* --- character ---------------------------------------------------- */
    const rf = document.getElementById('replace-file');
    const drop = document.getElementById('replace-drop');
    const msg = document.getElementById('replace-msg');

    /** One path for both browsing and dropping. */
    async function useImage(file) {
      if (!file) return;
      if (!/image\//.test(file.type)) {
        msg.style.color = '#fda4af';
        msg.textContent = 'That doesn’t look like an image.';
        return;
      }
      if (file.size > 40 * 1024 * 1024) {
        msg.style.color = '#fda4af';
        msg.textContent = 'That file is enormous — try one under 40 MB.';
        return;
      }
      msg.style.color = 'var(--faint)';
      msg.textContent = 'Processing…';
      try {
        const res = await P.alphaBounds.process(file);
        const hash = P.pets.hashOf(res.dataURL);

        // Same PNG as one we already have? Reuse it rather than storing a
        // second copy — just move it to the front and make it active.
        const existing = P.pets.findByHash(state, hash);
        if (existing) {
          P.pets.activate(state, existing.id);
          await save();
          msg.style.color = 'var(--ok)';
          msg.textContent = 'You already had that one — switched to it.';
          render();
          return;
        }

        const saved = await Bridge.call('character.save', { png: res.dataURL });
        P.pets.remember(state, { id: saved.id, aspect: res.aspect, hash: hash,
                                 name: file.name ? file.name.replace(/\.[^.]+$/, '') : null });
        await save();
        // Only now drop the image files that fell out of the history.
        Bridge.call('character.prune', { keep: P.pets.keepIds(state) });
        msg.style.color = 'var(--ok)';
        msg.textContent = res.warning || 'Updated — your pet has changed.';
        render();
      } catch (e) {
        msg.style.color = '#fda4af';
        msg.textContent = e.message || 'Could not use that file.';
      }
    }

    /* Switching and removing. Both only touch `character` and `recentPets`, so
       tasks, reminders, name, tone and every other preference are untouched. */
    const strip = document.querySelector('.petstrip');
    if (strip) {
      strip.onclick = async (e) => {
        const rm = e.target.closest('[data-rmpet]');
        if (rm) {
          e.stopPropagation();
          const out = P.pets.remove(state, rm.dataset.rmpet);
          if (!out.removed) return;
          await save();
          Bridge.call('character.prune', { keep: P.pets.keepIds(state) });
          render();
          return;
        }
        const pick = e.target.closest('[data-pet]');
        if (!pick) return;
        if (pick.dataset.pet === P.pets.activeId(state)) return;
        P.pets.activate(state, pick.dataset.pet);
        await save();
        render();
      };
    }

    if (drop) {
      drop.onclick = () => rf.click();
      ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, (e) => {
        e.preventDefault(); drop.classList.add('over');
      }));
      ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, (e) => {
        e.preventDefault(); drop.classList.remove('over');
      }));
      drop.addEventListener('drop', (e) => {
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        useImage(f);
      });
    }
    if (rf) rf.onchange = () => useImage(rf.files[0]);

    /* --- personality --------------------------------------------------- */
    const tones = document.getElementById('tones');
    if (tones) {
      tones.onclick = async (e) => {
        const b = e.target.closest('button[data-tone]');
        if (!b) return;
        const prev = p.tone || 'warm';
        const next = b.dataset.tone;
        if (next === prev) return;
        tones.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        p.tone = next;
        await applyToneCharacter(prev, next);
        await save();
        render();
      };
    }

    /* Some personalities come with a face. Selecting one swaps the character
       across; leaving it puts back whoever was there before — unless you have
       since chosen a different pet yourself, in which case we leave it alone. */
    async function applyToneCharacter(prevTone, nextTone) {
      const wantId = P.pets.builtinIdFor(nextTone);
      const activeNow = P.pets.activeId(state);

      if (wantId) {
        if (activeNow === wantId) return;
        let res;
        try { res = await Bridge.call('character.installBuiltin', { name: nextTone }); }
        catch (err) { console.warn('[tone] no bundled character for ' + nextTone, err); return; }
        if (!res || !res.id) return;
        // Remember who to put back, but never point at the built-in itself.
        if (!P.pets.isBuiltin(activeNow)) state.character.beforeToneId = activeNow || null;
        P.pets.remember(state, {
          id: res.id, aspect: res.aspect, name: P.voice.TONES[nextTone].label,
          hash: 'builtin:' + nextTone
        });
        Bridge.call('character.prune', { keep: P.pets.keepIds(state) });
        return;
      }

      const leavingId = P.pets.builtinIdFor(prevTone);
      if (!leavingId || activeNow !== leavingId) return;      // they changed it themselves
      const back = state.character.beforeToneId;
      if (back && P.pets.activate(state, back)) state.character.beforeToneId = null;
    }
    bindInput('username', v => p.userName = String(v || '').trim().slice(0, 24));

    const toneTry = document.getElementById('tone-try');
    if (toneTry) {
      toneTry.onclick = async () => {
        await save();                       // make sure the pet has the new tone
        Bridge.call('shell.testReminder', {});
      };
    }

    /* --- size / position ---------------------------------------------- */
    const size = document.getElementById('size');
    size.oninput = () => {
      document.getElementById('size-val').textContent = size.value + 'px';
      ch.size = Number(size.value);
      P.preview.setHeight(Math.min(140, Number(size.value)));
      save();
    };

    document.getElementById('corners').onclick = (e) => {
      const b = e.target.closest('button[data-c]');
      if (!b) return;
      document.querySelectorAll('#corners button').forEach(x => x.classList.toggle('on', x === b));
      Bridge.call('pet.moveToCorner', { corner: b.dataset.c });
    };
    const curMode = (ch.position && ch.position.mode) || 'bottom-right';
    const cb = document.querySelector(`#corners button[data-c="${curMode}"]`);
    if (cb) cb.classList.add('on');

    /* --- motion -------------------------------------------------------- */
    bindToggle('anim-enabled', v => { a.enabled = v; P.preview.config({ enabled: v }); });
    bindSeg('intensity', v => { a.intensity = v; P.preview.config({ intensity: v, enabled: a.enabled !== false }); });
    bindSelect('idle', v => { a.idle = v; P.preview.config({ idle: v }); });
    bindSelect('attention', v => { a.attention = v; });
    bindSelect('celebration', v => { a.celebration = v; });
    bindToggle('gravity', v => p.gravity = v);
    bindToggle('wander', v => p.wander = v);
    bindToggle('reduce', v => p.reduceWhenIdle = v);
    bindToggle('flip', v => { a.flip = v; P.preview.config({ flip: v }); });
    bindToggle('shadow', v => { p.showShadow = v; });

    // "Try" always fires on the actual pet — that is the only honest preview,
    // and the pet is already on screen next to this window.
    document.querySelectorAll('[data-preview]').forEach(btn => {
      btn.onclick = () => {
        const slot = btn.dataset.preview;
        if (slot === 'idle') { Bridge.call('shell.previewEvent', { event: 'popIn' }); return; }
        if (slot === 'celebration') { Bridge.call('shell.previewEvent', { event: 'celebration' }); return; }
        const name = a[slot];
        if (P.presets.oneshot[name]) Bridge.call('shell.previewEvent', { event: name });
      };
    });

    /* --- check-ins ----------------------------------------------------- */
    bindToggle('morning', v => p.morningCheckinEnabled = v);
    bindSeg('freq', v => p.checkInFrequencyMinutes = Number(v));
    bindInput('active-start', v => p.activeHoursStart = v);
    bindInput('active-end', v => p.activeHoursEnd = v);
    bindToggle('quiet', v => p.quietHoursEnabled = v);
    bindInput('max-int', v => p.maxInterruptionsPerHour = clampNum(v, 1, 8, 3));
    bindInput('min-gap', v => p.minMinutesBetweenInterruptions = clampNum(v, 5, 120, 20));
    bindInput('snooze', v => p.snoozeMinutes = clampNum(v, 5, 120, 15));
    bindInput('dwell', v => p.messageSeconds = clampNum(v, 3, 300, 45));

    /* --- wellbeing ----------------------------------------------------- */
    document.querySelectorAll('.rem-row[data-rem]').forEach(rowEl => {
      const id = rowEl.dataset.rem;
      const rem = (state.wellbeing || []).find(r => r.id === id);
      if (!rem) return;
      rowEl.querySelectorAll('input[data-f]').forEach(inp => {
        inp.onchange = () => {
          const f = inp.dataset.f;
          rem[f] = f === 'everyMinutes' ? clampNum(inp.value, 10, 480, 60) : inp.value;
          save();
        };
      });
      const tg = rowEl.querySelector('.toggle[data-f="enabled"]');
      if (tg) tg.onclick = () => { tg.classList.toggle('on'); rem.enabled = tg.classList.contains('on'); save(); };
      const tryBtn = rowEl.querySelector('[data-try]');
      if (tryBtn) tryBtn.onclick = () => Bridge.call('shell.testReminder', { id: id });
      const del = rowEl.querySelector('[data-del]');
      if (del) del.onclick = () => {
        state.wellbeing = state.wellbeing.filter(r => r.id !== id);
        save().then(render);
      };
    });

    const addRem = document.getElementById('add-rem');
    if (addRem) addRem.onclick = () => {
      const title = document.getElementById('new-rem-title').value.trim();
      if (!title) return;
      state.wellbeing = state.wellbeing || [];
      state.wellbeing.push({
        id: P.util.uid('r'), type: 'custom', title, emoji: '⏰',
        everyMinutes: clampNum(document.getElementById('new-rem-every').value, 10, 480, 90),
        from: document.getElementById('new-rem-from').value || '10:00',
        to: document.getElementById('new-rem-to').value || '18:00',
        enabled: true
      });
      save().then(render);
    };

    /* --- routine ------------------------------------------------------- */
    bindInput('day-end', v => p.dayEndTime = v);
    bindToggle('carry', v => p.carryForwardEnabled = v);

    /* --- special ------------------------------------------------------- */
    bindToggle('friday', v => p.fridayMode = v);

    const grid = document.getElementById('salary-grid');
    const nextEl = document.getElementById('salary-next');
    const offBtn = document.getElementById('salary-off');

    function showNextPayday() {
      if (!nextEl) return;
      const day = Number(p.salaryDay) || 0;
      if (!day) { nextEl.textContent = 'No payday celebration.'; return; }
      const key = T.salaryDateFor(Date.now(), day);
      const d = new Date(key + 'T12:00:00');
      const label = d.toLocaleDateString(undefined,
        { weekday: 'long', day: 'numeric', month: 'long' });
      const moved = d.getDate() !== Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
      nextEl.textContent = `This month: ${label}` + (moved ? ' — moved back off the weekend.' : '');
    }

    if (grid) {
      grid.onclick = (e) => {
        const b = e.target.closest('button[data-d]');
        if (!b) return;
        grid.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        p.salaryDay = Number(b.dataset.d);
        if (offBtn) { offBtn.classList.remove('primary'); offBtn.classList.add('ghost'); offBtn.textContent = 'Turn payday off'; }
        showNextPayday();
        save();
      };
    }
    if (offBtn) {
      offBtn.onclick = () => {
        p.salaryDay = 0;
        if (grid) grid.querySelectorAll('button').forEach(x => x.classList.remove('on'));
        offBtn.classList.add('primary'); offBtn.classList.remove('ghost');
        offBtn.textContent = 'Payday is off';
        showNextPayday();
        save();
      };
    }
    showNextPayday();

    /* --- behaviour ----------------------------------------------------- */
    const pt = document.getElementById('pause-today');
    if (pt) pt.onclick = () => {
      state.runtime = state.runtime || {};
      const already = state.runtime.pausedForDay === T.dayKey();
      state.runtime.pausedForDay = already ? null : T.dayKey();
      state.runtime.pausedUntil = null;
      saveRuntime({ pausedForDay: state.runtime.pausedForDay, pausedUntil: null }).then(render);
    };
    const busy = document.getElementById('busy');
    if (busy) busy.onclick = () => {
      busy.classList.toggle('on');
      state.runtime = state.runtime || {};
      state.runtime.busyMode = busy.classList.contains('on');
      saveRuntime({ busyMode: state.runtime.busyMode });
    };
    bindToggle('ontop', v => { p.alwaysOnTop = v; Bridge.call('pet.setAlwaysOnTop', { enabled: v }); });
    bindToggle('native', v => p.nativeNotifications = v);
    bindInput('autohide', v => p.autoHideMinutes = clampNum(v, 0, 120, 2));

    const lg = document.getElementById('launch');
    if (lg) lg.onclick = async () => {
      lg.classList.toggle('on');
      const on = lg.classList.contains('on');
      const ok = await Bridge.call('shell.setLaunchAtLogin', { enabled: on }).catch(() => false);
      if (!ok) lg.classList.toggle('on');
      launchAtLogin = lg.classList.contains('on');
    };
  }

  function clampNum(v, lo, hi, fb) {
    const n = parseInt(v, 10);
    if (isNaN(n)) return fb;
    return Math.min(Math.max(n, lo), hi);
  }

  function bindToggle(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.onclick = () => { el.classList.toggle('on'); fn(el.classList.contains('on')); save(); };
  }
  function bindSeg(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.onclick = (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      fn(b.dataset.v); save();
    };
  }
  function bindSelect(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.onchange = () => { fn(el.value); save(); };
  }
  function bindInput(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.onchange = () => { fn(el.value); save(); };
  }

  return { init, setState, showPane };
})();

/* The settings copy references the stale-task window; keep it in one place. */
P.tasks_STALE = 8;
