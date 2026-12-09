/* Every conversation the pet can have.

   The tone rules, in one place:
     · never guilt, never a score, never "overdue"
     · one obvious action, always escapable
     · warm, short, slightly cheeky

   Each flow follows the same arc: notice -> slide in -> talk -> react -> retreat. */
window.P = window.P || {};

P.dialogs = (function () {
  const T = P.time;
  const U = P.util;
  const M = P.machine;
  const S = M.S;

  /* ------------------------------------------------------------ arc helpers */

  /* How long anything the pet says stays on screen before it packs up by
     itself. One number for every auto-dismissing bubble, so a reaction is never
     gone before you've read it — her lines in particular are long. */
  function dwellMs() { return P.util.dwellMs(P.store.prefs().messageSeconds); }

  function attentionAnimName() {
    const a = P.store.anim();
    return P.presets.oneshot[a.attention] ? a.attention : 'bounce';
  }
  function celebrationAnimName() {
    const a = P.store.anim();
    return P.presets.oneshot[a.celebration] ? a.celebration : 'jump';
  }

  /**
   * Bring the pet forward and open a bubble.
   * @param spec  bubble spec
   * @param opts  { kind, userInitiated, emotion, skipAnnounce }
   * @returns true if it was shown
   */
  async function present(spec, opts) {
    const o = opts || {};

    if (!o.userInitiated) {
      const gate = P.governor.canInterrupt({ kind: o.kind });
      if (!gate.ok) return false;
    }

    // The pet takes itself off screen when ignored, so having something to say
    // means sliding back into view first. `ensureVisible` returns false only if
    // the user hid it by hand — that choice is respected, and a native
    // notification is the fallback (never both at once).
    /* Check we can actually get a word out *before* sliding into view. This
       used to happen the other way round, so a machine parked in QUIET or BUSY
       would bring the pet on screen and then bail — the pet turning up,
       standing there, and saying nothing. */
    if (!M.can(S.ATTENTION) && !o.userInitiated) {
      Bridge.call('shell.log', {
        msg: 'present(' + o.kind + ') skipped: cannot reach ATTENTION from ' + M.current
      }).catch(() => {});
      return false;
    }

    if (!P.app.petVisible()) {
      const came = await P.app.ensureVisible();
      if (!came) {
        if (!o.userInitiated && P.store.prefs().nativeNotifications) {
          Bridge.call('shell.notify', { title: spec.title || 'Desktop Pet', body: spec.body || '' });
          P.governor.record(o.kind);
        }
        return false;
      }
    }

    const wasAsleep = M.is(S.SLEEPING);

    if (!M.to(S.ATTENTION, { kind: o.kind })) {
      // Only legal path left is a forced reset (e.g. user summoned the pet).
      if (!o.userInitiated) return false;
      M.to(S.ATTENTION, { kind: o.kind }, { force: true });
    }

    P.engine.setEmotion(o.emotion || 'curious');
    if (wasAsleep) await P.engine.play('yawn', { gain: 0.8 });
    if (!o.skipAnnounce) {
      // Callers can ask for a specific announcement so the movement matches
      // what is about to be said — a gentle first nudge should not arrive with
      // the same energy as a celebration.
      const ann = o.announce || { name: attentionAnimName(), gain: 0.9 };
      await P.engine.play(ann.name, { gain: ann.gain == null ? 0.9 : ann.gain });
    }

    M.to(S.ENTERING, { kind: o.kind });
    P.engine.play('slideIn', { dir: 'up' });

    M.to(S.INTERACTING, { kind: o.kind });
    if (P.bubble.open(spec) === false) {
      // Refused as empty — don't leave the pet standing there mid-conversation.
      retreat(null, 'neutral');
      return false;
    }

    if (!o.userInitiated) P.governor.record(o.kind);
    P.governor.markSeen();
    P.store.save();
    return true;
  }

  /** React, then slide back to wherever the pet lives. */
  async function retreat(reactAnim, emotionAfter) {
    if (reactAnim && M.isAny(S.INTERACTING, S.REACTING, S.CELEBRATING)) {
      M.to(S.REACTING, {});
      P.engine.setEmotion(emotionAfter || 'happy');
      await P.engine.play(reactAnim);
    }
    P.bubble.close();
    M.to(S.EXITING, {});
    await P.engine.play('slideOut', { dir: 'down' });
    P.app.settle();
  }

  /** Swap the bubble contents without the pet leaving and coming back. */
  function replace(spec) {
    M.to(S.INTERACTING, M.context);
    if (P.bubble.open(spec) === false) retreat(null, 'neutral');
  }

  /** A short confirmation that closes itself. */
  function flash(title, body, anim) {
    const text = String(title == null ? '' : title).trim();
    if (anim) P.engine.play(anim);
    if (!text) {
      // Nothing to say: go straight back to idle rather than flashing a box
      // with nothing in it.
      retreat(null, 'happy');
      return;
    }
    replace({ title: text, body: body, autoDismissMs: dwellMs(),
              onAutoDismiss: () => retreat(null, 'happy') });
  }

  /* --------------------------------------------------------- morning check-in */

  function greeting(ts) { return P.voice.greeting(T.minutesOfDay(ts)); }

  async function morningCheckin(opts) {
    const r = P.store.runtime();
    const carried = (r.pendingCarry || []).map(P.tasks.byId).filter(t => t && t.status === 'open');
    const away = r.awayDays || 0;

    let title = `${greeting(T.now())} What's on the list today?`;
    let body = 'Type it however you like — commas, "and", one long sentence. I’ll sort it out.';

    if (away >= 2) {
      title = 'Hey, good to see you 👋';
      body = `It’s been a few days — nothing’s piled up, I cleared the old stuff. What do you want to get done today?`;
    } else if (r.freshStart) {
      // Yesterday was fully cleared, so today starts genuinely empty.
      const fresh = P.voice.freshStartLine();
      if (fresh) { title = fresh; body = 'What’s on the list today?'; }
    } else if (carried.length) {
      title = `A couple of things followed you over from yesterday 👀`;
      body = 'Add anything new, or just hit save and get going.';
    } else if (T.isFriday()) {
      title = 'Morning — and it’s Friday 🎉';
      body = 'What needs to happen before the weekend?';
    }

    const shown = await present({
      title, body,
      tasks: carried.length ? carried : null,
      input: { placeholder: 'Finish presentation, call John, send invoice…', hint: '↵ to save · esc to skip' },
      actions: [
        { id: 'save', label: 'Save', variant: 'primary' },
        { id: 'none', label: 'Nothing today', variant: 'ghost' }
      ],
      onSubmit: (text) => handleCheckinText(text),
      onDismiss: () => { P.routine.markDone('morningCheckin'); retreat(null, 'neutral'); },
      onTaskToggle: (id, li) => toggleTask(id, li),
      onAction: (id, payload) => {
        if (id === 'save') {
          if (payload.text) handleCheckinText(payload.text);
          else { P.routine.markDone('morningCheckin'); flash('Got it.', 'I’ll check in later.', 'nod'); }
        } else {
          P.routine.markDone('morningCheckin');
          flash('Fair enough.', 'I’ll stay out of the way.', 'nod');
        }
      }
    }, Object.assign({ kind: 'morningCheckin', emotion: 'curious' }, opts));

    if (shown) {
      P.routine.markDone('morningCheckin');
      P.events.emit(P.events.NAMES.MORNING_CHECKIN, {});
      r.pendingCarry = [];
      r.freshStart = false;
      P.store.save();
    }
    return shown;
  }

  async function handleCheckinText(text) {
    P.engine.setEmotion('thinking');
    const res = await P.conversation.parse(text, { mode: 'checkin', tasks: P.tasks.forToday() });
    const made = applyIntents(res.intents);
    P.routine.markDone('morningCheckin');

    if (made.added.length) {
      P.routine.bumpSession('tasksCreated', made.added.length);
      const n = made.added.length;
      flash(n === 1 ? 'One thing. Nice and clear.' : `${n} things. Got it.`,
            made.added.map(t => '· ' + t.title).join('\n'),
            celebrationAnimName() === 'party' ? 'happyHop' : 'happyHop');
      P.engine.setEmotion('happy');
    } else if (made.completed.length) {
      flash('Off to a strong start.', '', 'happyHop');
    } else {
      flash('Noted.', '', 'nod');
    }
  }

  /* -------------------------------------------------------- periodic check-in */

  async function checkin(opts) {
    const open = P.tasks.openForToday();
    const done = P.tasks.doneForToday();
    if (!open.length && !done.length) return false;

    const r = P.store.runtime();

    const shown = await present({
      title: P.voice.checkinTitle(done.length),
      body: done.length ? `${done.length} down${open.length ? `, ${open.length} to go. No pressure.` : ' — that’s the lot.'}`
                        : 'No pressure at all — just wondering where you’re at.',
      tasks: P.tasks.forToday(),
      input: { placeholder: 'e.g. finished the invoice · move John to tomorrow', hint: 'Or just tick things off' },
      actions: [
        { id: 'ok', label: 'Looks good', variant: 'primary' },
        { id: 'later', label: 'Not now', variant: 'ghost' }
      ],
      onTaskToggle: (id, li) => toggleTask(id, li),
      onSubmit: (text) => handleChat(text),
      onDismiss: () => retreat(null, 'neutral'),
      onAction: (id) => {
        if (id === 'later') P.governor.pauseFor(45);
        retreat('nod', 'neutral');
      }
    }, Object.assign({ kind: 'checkin', emotion: 'curious' }, opts));

    if (shown) {
      r.lastCheckinAt = T.now();
      P.store.save();
      P.events.emit(P.events.NAMES.CHECKIN, {});
    }
    return shown;
  }

  /* --------------------------------------------------------------- reminders */

  async function reminder(due, opts) {
    const rem = due.reminder;
    const st = due.state || P.reminders.state(rem.id);

    /* How insistent to be. The reminder engine already counts unanswered asks;
       the voice turns that into gentle -> cheeky -> letting go. */
    const stage = P.voice.reminderStage(st.ignoreStreak);
    const lettingGo = stage === P.voice.STAGE.LETTING_GO;

    // How long has it actually been? Prefer the last time they *did* it, then
    // the last time we asked, then the start of today's window — so the line
    // says something true rather than something generic.
    const now = T.now();
    const from = T.parseHM(rem.from, 10 * 60);
    const windowStart = T.atMinutes(now, from);

    const marks = [st.lastActionAt || 0, st.lastFiredAt || 0];
    // Only count today's window opening if it has actually happened — before
    // 10am it is a future timestamp and would produce a negative elapsed.
    if (windowStart <= now) marks.push(windowStart);
    const since = Math.max.apply(null, marks);

    // null means "genuinely don't know", which the voice renders as a vague
    // phrase rather than inventing a duration.
    const elapsedMinutes = since > 0 ? Math.max(0, Math.round((now - since) / 60000)) : null;

    const line = P.voice.reminderLine(rem, {
      stage: stage,
      elapsedMinutes: elapsedMinutes,
      night: P.routine.isNight(now)
    });

    /* The movement carries as much of the feeling as the words do. */
    const announce = lettingGo ? { name: 'shrug', gain: 0.8 }
                   : stage === P.voice.STAGE.GENTLE ? { name: 'nod', gain: 0.55 }
                   : { name: attentionAnimName(), gain: 0.9 };

    /* Letting go means one soft line and a single way out — offering three
       buttons would undercut the whole point of backing off. */
    const actions = lettingGo
      ? [{ id: 'done', label: 'Actually, done', variant: 'primary' },
         { id: 'okay', label: 'Okay', variant: 'ghost' }]
      : [{ id: 'done', label: 'Done', variant: 'primary' },
         { id: 'later', label: 'Later', variant: '' },
         { id: 'skip', label: 'Skip', variant: 'ghost' }];

    const shown = await present({
      title: line.title,
      body: line.body,
      actions: actions,
      // If it's never answered, treat it as ignored and back off — quietly.
      // Letting go is the one message that should not hang around.
      autoDismissMs: lettingGo ? P.util.lettingGoMs(dwellMs()) : dwellMs(),
      onAutoDismiss: () => {
        if (!lettingGo) P.reminders.ignored(rem.id);
        retreat(lettingGo ? 'shrug' : null, 'neutral');
      },
      onDismiss: () => {
        if (!lettingGo) P.reminders.ignored(rem.id);
        retreat(lettingGo ? 'shrug' : null, 'neutral');
      },
      onAction: (id) => {
        if (id === 'done') {
          P.reminders.done(rem.id);
          P.engine.setEmotion('happy');
          flash(P.voice.doneLine(), '', 'happyHop');
        } else if (id === 'later') {
          const mins = P.reminders.later(rem.id);
          flash(P.voice.laterLine(mins), '', 'nod');
        } else if (id === 'skip') {
          P.reminders.skip(rem.id);
          flash(P.voice.skipLine(), '', 'shrug');
        } else {
          // "Okay" on a letting-go nudge: no bookkeeping, just leave.
          retreat('shrug', 'neutral');
        }
      }
    }, Object.assign({
      kind: 'reminder:' + rem.id,
      emotion: lettingGo ? 'neutral' : 'curious',
      announce: announce
    }, opts));

    if (shown) {
      // A reminder fired on demand must not move the real schedule along —
      // otherwise trying it out would silently suppress the genuine one.
      if (!(opts && opts.test)) P.reminders.fired(rem.id);
      P.events.emit(P.events.NAMES.REMINDER_DUE, { id: rem.id, test: !!(opts && opts.test) });
    }
    return shown;
  }

  /* ------------------------------------------------------------- end of day */

  async function endOfDay(opts) {
    const done = P.tasks.doneForToday();
    const pending = P.tasks.openForToday();
    const remDone = P.reminders.doneToday();

    if (!done.length && !pending.length) {
      P.routine.markDone('endOfDay');
      return false;
    }

    const sections = [];
    if (done.length) sections.push({ label: 'Done', tasks: done, readonly: true });
    if (pending.length) sections.push({ label: 'Still pending', tasks: pending });

    let body;
    if (done.length && !pending.length) body = 'All of it. That’s a clean day.';
    else if (done.length) body = `${done.length} done${remDone ? `, and ${remDone} wellbeing nudge${remDone > 1 ? 's' : ''}` : ''}.`;
    else body = 'Some days are like that. Nothing lost.';

    const actions = [];
    if (pending.length) {
      actions.push({ id: 'carry', label: 'Carry these into tomorrow', variant: 'primary' });
      actions.push({ id: 'skip', label: 'Leave them', variant: 'ghost' });
    } else {
      actions.push({ id: 'done', label: 'Goodnight', variant: 'primary' });
    }

    const shown = await present({
      title: P.voice.eodTitle(),
      body,
      sections,
      wide: true,
      actions,
      onTaskToggle: (id, li) => toggleTask(id, li),
      onDismiss: () => { P.routine.markDone('endOfDay'); retreat(null, 'sleepy'); },
      onAction: async (id) => {
        P.routine.markDone('endOfDay');
        if (id === 'carry') {
          const tomorrow = T.addDays(T.dayKey(), 1);
          for (const t of P.tasks.openForToday()) {
            t.targetDate = tomorrow;
            t.carriedForwardCount = (t.carriedForwardCount || 0) + 1;
          }
          P.store.save();
          flash('Moved to tomorrow.', P.voice.signOff(), 'nod');
        } else if (id === 'skip') {
          flash('Left as they are.', P.voice.signOff(), 'nod');
        } else {
          flash(P.voice.signOff(), '', 'yawn');
        }
        const cur = P.routine.session();
        cur.endTime = T.now();
        cur.tasksCompleted = done.length;
        P.store.save();
      }
    }, Object.assign({ kind: 'endOfDay', emotion: 'sleepy' }, opts));

    if (shown) P.events.emit(P.events.NAMES.END_OF_DAY, {});
    return shown;
  }

  /* --------------------------------------------------------- special days */

  async function friday(opts) {
    const w = P.tasks.weekStats();
    const shown = await present({
      title: P.voice.fridayTitle(),
      body: w.completed ? 'Look at what you got through this week.' : 'Made it to the end of the week. That counts.',
      stats: w.completed || w.reminderDone ? [
        { n: w.completed, k: w.completed === 1 ? 'thing done' : 'things done' },
        { n: w.reminderDone, k: 'breaks taken' }
      ] : null,
      actions: [{ id: 'weekend', label: 'Weekend mode', variant: 'primary' }],
      onDismiss: () => retreat(null, 'happy'),
      onAction: () => {
        flash('Weekend mode activated.', 'I’ll keep it quiet until Monday.', null);
        P.engine.setEmotion('excited');
      }
    }, Object.assign({ kind: 'friday', emotion: 'excited' }, opts));

    if (shown) {
      P.routine.markDone('friday');
      celebrate('big');
      P.events.emit(P.events.NAMES.FRIDAY, {});
    }
    return shown;
  }

  async function payday(opts) {
    const shown = await present({
      title: P.voice.paydayTitle(),
      body: 'That’s all I know about it. Just thought it was worth marking.',
      actions: [{ id: 'nice', label: 'Nice', variant: 'primary' }],
      onDismiss: () => retreat(null, 'happy'),
      onAction: () => { flash('Enjoy it.', '', null); }
    }, Object.assign({ kind: 'payday', emotion: 'excited' }, opts));

    if (shown) {
      P.routine.markDone('payday');
      celebrate('play');
      P.events.emit(P.events.NAMES.PAYDAY, {});
    }
    return shown;
  }

  /**
   * A celebration, sized to the occasion.
   * @param scale 'big'    Friday — the loudest thing the pet does all week
   *              'play'   payday — cheeky rather than triumphant
   *              default  a completed list
   */
  function celebrate(scale) {
    M.to(S.CELEBRATING, {});
    const c = P.engine.charRect();
    const origin = { x: c.x + c.w / 2, y: c.y + c.h * 0.25 };
    P.engine.setEmotion('celebrating');

    if (scale === 'big') {
      P.confetti.burst(origin, { count: 52 });
      P.engine.play('party', { gain: 1.3 });
    } else if (scale === 'play') {
      P.confetti.burst(origin, { count: 26 });
      P.engine.play('excitedShake', { gain: 1.1 });
      setTimeout(() => P.engine.play('happyHop', { gain: 1 }), 380);
    } else {
      P.confetti.burst(origin, { count: 38 });
      P.engine.play('party', { gain: 1.1 });
    }
  }

  /* -------------------------------------------------------- carried too long */

  async function chronicAsk(task, opts) {
    return present({
      title: 'We’ve been carrying this one around for a while.',
      bodyStrong: task.title,
      body: `${task.carriedForwardCount} days now. No judgement — what do you want to do with it?`,
      actions: [
        { id: 'keep', label: 'Keep it', variant: 'primary' },
        { id: 'later', label: 'Next week', variant: '' },
        { id: 'drop', label: 'Let it go', variant: 'ghost' }
      ],
      onDismiss: () => retreat(null, 'neutral'),
      onAction: (id) => {
        if (id === 'keep') { task.carriedForwardCount = 0; P.store.save(); flash('Kept.', 'Fresh start on it.', 'nod'); }
        else if (id === 'later') { P.tasks.move(task.id, 7); flash('Next week it is.', '', 'nod'); }
        else { P.tasks.drop(task.id); flash('Let go.', 'That’s allowed.', 'acknowledge'); }
      }
    }, Object.assign({ kind: 'chronic', emotion: 'curious' }, opts));
  }

  /* ------------------------------------------------------- user-initiated */

  /* ------------------------------------------------------- the checklist ----
     One dialog serves both "add a task" and "show me today": a live checklist
     with a box underneath. Enter adds an item and leaves the caret where it is,
     so a whole list can be typed without ever touching the mouse. Enter on an
     empty box closes it. */

  async function checklist(opts) {
    const o = opts || {};
    const initial = P.tasks.forToday();
    const open = initial.filter(t => t.status === 'open');

    let title = o.title;
    if (!title) {
      if (!initial.length) title = 'What do you need to do?';
      else if (!open.length) title = 'All done today 🎉';
      else title = open.length === 1 ? '1 thing left today' : `${open.length} things left today`;
    }

    const spec = {
      title,
      body: o.body != null ? o.body
        : (initial.length ? 'Tick things off, or type to add more.' : 'Type it and hit Enter. Add as many as you like.'),
      tasks: initial.length ? initial : null,
      input: {
        placeholder: initial.length ? 'Add another…' : 'Send the invoice…',
        hint: '↵ adds it · empty ↵ closes'
      },
      actions: [{ id: 'done', label: 'Done', variant: 'primary' }],

      onTaskToggle: (id, li) => toggleTask(id, li),

      onSubmit: async (text) => {
        const res = await P.conversation.parse(text, { mode: 'chat', tasks: P.tasks.forToday() });
        const out = applyIntents(res.intents);

        // A plain new item is the common case: append it and carry on typing.
        if (out.added.length) {
          P.bubble.appendTasks(out.added, (id, li) => toggleTask(id, li));
          P.bubble.resetInput('Add another…');
          P.engine.play('acknowledge', { gain: 0.7 });
          refreshHeading();
          return;
        }

        // Anything else the user said still works from the same box.
        if (out.completed.length) {
          for (const t of out.completed) {
            const li = document.querySelector(`#bubble li[data-task="${t.id}"]`);
            if (li) li.classList.add('done');
          }
          P.bubble.resetInput('Add another…');
          P.engine.setEmotion('happy');
          P.engine.play('happyHop', { gain: 0.85 });
          refreshHeading();
          return;
        }
        if (out.moved.length || out.dropped.length) {
          for (const t of out.moved.concat(out.dropped)) P.bubble.removeTask(t.id);
          P.bubble.resetInput('Add another…');
          P.engine.play('nod');
          refreshHeading();
          return;
        }
        if (out.listRequested) { P.bubble.resetInput('Add another…'); refreshHeading(); return; }
        if (out.unknown) {
          const t = P.tasks.add(out.unknown, { source: 'chat' });
          if (t) P.bubble.appendTasks([t], (id, li) => toggleTask(id, li));
          P.bubble.resetInput('Add another…');
          refreshHeading();
          return;
        }
        P.bubble.resetInput('Add another…');
        refreshHeading();
      },

      onEmptySubmit: () => retreat('nod', 'neutral'),
      onDismiss: () => retreat(null, 'neutral'),
      onAction: () => retreat('nod', 'neutral')
    };

    return present(spec, Object.assign(
      { kind: o.kind || 'checklist', userInitiated: true, emotion: 'curious', skipAnnounce: true },
      o.presentOpts || {}));
  }

  function refreshHeading() {
    const list = P.tasks.forToday();
    const open = list.filter(t => t.status === 'open');
    const title = !list.length ? 'What do you need to do?'
      : (!open.length ? 'All done today 🎉'
        : (open.length === 1 ? '1 thing left today' : `${open.length} things left today`));
    P.bubble.setHeading(title, list.length ? 'Tick things off, or type to add more.' : null);
  }

  async function addTask() { return checklist({ kind: 'addTask' }); }

  async function showToday() { return checklist({ kind: 'showToday' }); }

  /** Clicking the pet. Context-aware so a click is never a dead end. */
  async function poke() {
    if (P.bubble.isOpen()) { retreat(null, 'neutral'); return; }

    const r = P.store.runtime();
    if (r.characterMissing) return characterMissing();

    // Anything pending gets surfaced first — a click means "I'm here now".
    const pendingChronic = (r.pendingChronic || []).map(P.tasks.byId).filter(t => t && t.status === 'open');
    if (pendingChronic.length) {
      r.pendingChronic = r.pendingChronic.slice(1);
      P.store.save();
      return chronicAsk(pendingChronic[0], { userInitiated: true });
    }

    const decision = P.routine.decide(T.now(), 0);
    if (decision && decision.kind !== 'checkin') return run(decision, { userInitiated: true });

    return checklist({ kind: 'poke' });
  }

  async function characterMissing() {
    return present({
      title: 'I can’t find my picture 😅',
      body: 'The image file went missing. Your tasks are all safe — just pick a new character.',
      actions: [
        { id: 'pick', label: 'Choose a character', variant: 'primary' },
        { id: 'later', label: 'Later', variant: 'ghost' }
      ],
      onDismiss: () => { P.routine.markDone('characterMissingAsked'); retreat(null, 'neutral'); },
      onAction: (id) => {
        P.routine.markDone('characterMissingAsked');
        if (id === 'pick') Bridge.call('shell.openSettings');
        retreat(null, 'neutral');
      }
    }, { kind: 'characterMissing', userInitiated: true, emotion: 'concerned' });
  }

  /* ------------------------------------------------------------ chat plumbing */

  async function handleChat(text) {
    P.engine.setEmotion('thinking');
    P.engine.play('acknowledge');
    const res = await P.conversation.parse(text, { mode: 'chat', tasks: P.tasks.forToday() });
    const out = applyIntents(res.intents);

    if (out.listRequested) {
      const list = P.tasks.forToday();
      const open = list.filter(t => t.status === 'open');
      replace({
        title: open.length ? `${open.length} left today` : 'Nothing left 🎉',
        tasks: list,
        actions: [{ id: 'close', label: 'Close', variant: 'ghost' }],
        onTaskToggle: (id, li) => toggleTask(id, li),
        onAction: () => retreat(null, 'neutral')
      });
      return;
    }

    if (out.nothingDone) {
      const open = P.tasks.openForToday();
      replace({
        title: 'Didn’t happen today? That’s okay.',
        body: open.length ? 'Want me to move them to tomorrow?' : 'Tomorrow’s a clean slate.',
        actions: open.length ? [
          { id: 'move', label: 'Move to tomorrow', variant: 'primary' },
          { id: 'keep', label: 'Leave them', variant: 'ghost' }
        ] : [{ id: 'keep', label: 'Okay', variant: 'primary' }],
        onAction: (id) => {
          if (id === 'move') {
            const tomorrow = T.addDays(T.dayKey(), 1);
            for (const t of open) { t.targetDate = tomorrow; t.carriedForwardCount = (t.carriedForwardCount || 0) + 1; }
            P.store.save();
            flash('Moved.', 'Nothing lost.', 'nod');
          } else retreat('nod', 'neutral');
        }
      });
      return;
    }

    if (out.allDone) {
      for (const t of P.tasks.openForToday()) P.tasks.complete(t.id);
      replace({ title: 'Everything? Look at you.', body: '', autoDismissMs: dwellMs(),
                onAutoDismiss: () => retreat(null, 'happy') });
      celebrate();
      return;
    }

    const bits = [];
    if (out.added.length) bits.push(`Added ${out.added.length === 1 ? '“' + out.added[0].title + '”' : out.added.length + ' things'}`);
    if (out.completed.length) bits.push(`Ticked off ${out.completed.length === 1 ? '“' + out.completed[0].title + '”' : out.completed.length + ' things'}`);
    if (out.moved.length) bits.push(`Moved “${out.moved[0].title}” to ${out.movedLabel || 'later'}`);
    if (out.dropped.length) bits.push(`Let go of “${out.dropped[0].title}”`);
    if (out.reminders.length) bits.push(`I’ll nudge you about “${out.reminders[0].title}”${out.reminderLabel ? ' at ' + out.reminderLabel : ''}`);

    if (bits.length) {
      const anim = out.completed.length ? 'happyHop' : 'nod';
      flash(bits.join(' · '), '', anim);
      P.engine.setEmotion(out.completed.length ? 'happy' : 'neutral');
      if (out.completed.length && !P.tasks.openForToday().length) setTimeout(celebrate, 400);
      return;
    }

    if (out.smalltalk) { flash(U.pick(['Hey 👋', 'Hello.', 'Here.', 'Anytime.']), '', 'nod'); return; }

    if (out.unknown) {
      replace({
        title: 'I didn’t quite catch that.',
        body: `Want me to add “${out.unknown}” as a task?`,
        actions: [
          { id: 'add', label: 'Yes, add it', variant: 'primary' },
          { id: 'no', label: 'No', variant: 'ghost' }
        ],
        onAction: (id) => {
          if (id === 'add') { const t = P.tasks.add(out.unknown, { source: 'chat' }); flash('Added.', t.title, 'nod'); }
          else retreat('nod', 'neutral');
        }
      });
      return;
    }

    flash('Got it.', '', 'nod');
  }

  /** Turn parsed intents into real changes. */
  function applyIntents(intents) {
    const out = { added: [], completed: [], moved: [], dropped: [], reminders: [],
                  listRequested: false, nothingDone: false, allDone: false,
                  smalltalk: false, unknown: null, movedLabel: null, reminderLabel: null };
    const I = P.conversation.INTENT;

    for (const it of intents || []) {
      switch (it.type) {
        case I.ADD: {
          for (const title of it.titles || []) {
            const t = P.tasks.add(title, { source: 'chat', targetDate: it.targetDate });
            if (!t) continue;
            if (it.completeImmediately) { P.tasks.complete(t.id); out.completed.push(t); }
            else out.added.push(t);
          }
          break;
        }
        case I.COMPLETE: {
          const t = P.tasks.complete(it.taskId);
          if (t) out.completed.push(t);
          break;
        }
        case I.MOVE: {
          const t = P.tasks.move(it.taskId, it.targetDate);
          if (t) { out.moved.push(t); out.movedLabel = it.whenLabel || it.targetDate; }
          break;
        }
        case I.DROP: {
          const t = P.tasks.drop(it.taskId);
          if (t) out.dropped.push(t);
          break;
        }
        case I.REMIND: {
          const t = P.tasks.add(it.title, { source: 'chat', targetDate: it.targetDate,
                                            reminderTime: it.atMinutes });
          if (t) { out.reminders.push(t); out.reminderLabel = it.atMinutes != null ? T.label(it.atMinutes) : null; }
          break;
        }
        case I.LIST:          out.listRequested = true; break;
        case I.NOTHING_DONE:  out.nothingDone = true; break;
        case I.ALL_DONE:      out.allDone = true; break;
        case I.SMALLTALK:     out.smalltalk = true; break;
        case I.UNKNOWN:       out.unknown = it.phrase; break;
      }
    }
    if (out.added.length) P.routine.bumpSession('tasksCreated', out.added.length);
    if (out.completed.length) P.routine.bumpSession('tasksCompleted', out.completed.length);
    return out;
  }

  /** Tick a task off from inside the bubble, with immediate feedback. */
  function toggleTask(id, li) {
    const t = P.tasks.byId(id);
    if (!t) return;
    if (t.status === 'done') {
      P.tasks.reopen(id);
      li.classList.remove('done');
      return;
    }
    P.tasks.complete(id);
    li.classList.add('done');
    P.engine.setEmotion('happy');
    P.engine.play('happyHop', { gain: 0.85 });
    P.routine.bumpSession('tasksCompleted', 1);

    if (!P.tasks.openForToday().length && P.tasks.doneForToday().length) {
      setTimeout(() => {
        if (!P.bubble.isOpen()) return;
        replace({ title: P.voice.allDoneTitle(), body: 'Whole list, done.',
                  // Letting go is the one message that should not hang around.
      autoDismissMs: lettingGo ? P.util.lettingGoMs(dwellMs()) : dwellMs(), onAutoDismiss: () => retreat(null, 'happy') });
        celebrate();
      }, 620);
    }
  }

  /* Dispatch a routine decision. */
  function run(decision, opts) {
    switch (decision.kind) {
      case 'morningCheckin':   return morningCheckin(opts);
      case 'checkin':          return checkin(opts);
      case 'reminder':         return reminder(decision.payload, opts);
      case 'endOfDay':         return endOfDay(opts);
      case 'friday':           return friday(opts);
      case 'payday':           return payday(opts);
      case 'characterMissing': return characterMissing();
      default: return Promise.resolve(false);
    }
  }

  return { present, retreat, replace, flash, run, celebrate, dwellMs,
           morningCheckin, checkin, reminder, endOfDay, friday, payday,
           addTask, showToday, checklist, poke, chronicAsk, characterMissing,
           handleChat, applyIntents, toggleTask };
})();
