/* Pet window orchestrator: boots everything, wires the state machine to the
   animation engine, owns the click-through geometry, the drag gesture and the
   single scheduling tick. */
window.P = window.P || {};

P.app = (function () {
  const T = P.time;
  const M = P.machine;
  const S = M.S;

  let els = {};
  let idleSeconds = 0;
  let tickTimer = null;
  let visible = true;
  let moodHoldUntil = 0;
  let restTimer = null;
  let lastInteractionAt = Date.now();
  /* Guards against firing a second autoHide while the first is still sliding.
     It is *only* an in-flight guard — the shell's `pet:visible` event is the
     authority on whether the pet is on screen, and clears it either way. */
  let autoHideInFlight = false;

  /* ------------------------------------------------------------ hit testing */

  P.hits = (function () {
    let queued = false;

    function refresh() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const rects = [];
        const c = P.engine.charRect();
        // A few px of margin makes the pet easy to grab without feeling sticky.
        rects.push({ x: c.x - 4, y: c.y - 4, w: c.w + 8, h: c.h + 8 });

        const b = P.bubble.rect();
        if (b) rects.push({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 });

        Bridge.call('pet.setHitRects', { rects }).catch(() => {});
      });
    }
    return { refresh };
  })();

  /* -------------------------------------------------------------- dragging */

  /* --------------------------------------------------- gestures on the pet

     click            pet it (delight only, never a task prompt)
     double click     open the checklist
     right click      treat tray
     drag             physical dangle; a fast downward release hurts
  */

  function installDrag() {
    let dragging = false, lastX = 0, lastY = 0, moved = 0, downAt = 0;
    let clickTimer = null;

    const target = els.motion;

    target.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      dragging = true;
      lastX = ev.screenX; lastY = ev.screenY;
      moved = 0;
      downAt = Date.now();
      els.motion.classList.add('dragging');
      touched();
      P.physics.grab(ev.screenX, ev.screenY);
      P.world.grab();
      Bridge.call('pet.dragStart').catch(() => {});
      P.governor.markSeen();
    });

    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      const dx = ev.screenX - lastX;
      const dy = ev.screenY - lastY;
      lastX = ev.screenX; lastY = ev.screenY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (dx || dy) {
        P.physics.move(dx, dy, ev.screenY);
        Bridge.call('pet.dragBy', { dx, dy })
          .then((info) => P.world.onDragApplied(info))
          .catch(() => {});
      }
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      els.motion.classList.remove('dragging');
      Bridge.call('pet.dragEnd').catch(() => {});

      // The visual wobble comes from the springs; the fall, the landing and any
      // resulting damage are the world's job.
      const thrown = P.physics.release();
      P.world.release(thrown.vx, thrown.vy);

      touched();
      const quick = Date.now() - downAt < 450;
      if (moved < 5 && quick) {
        // A tap. Wait briefly to see whether a second one is coming.
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => { clickTimer = null; P.play.pet(); }, 190);
      }
      P.hits.refresh();
    });

    target.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      touched();
      clearTimeout(clickTimer);
      clickTimer = null;
      P.dialogs.poke();
    });

    target.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      touched();
      clearTimeout(clickTimer);
      clickTimer = null;
      if (P.bubble.isOpen()) { P.dialogs.retreat(null, 'neutral'); return; }
      P.play.openTreatTray();
    });

    // The placeholder is a button in disguise.
    els.fallback.addEventListener('click', () => P.dialogs.characterMissing());
  }

  /* ------------------------------------------------------- state -> animation */

  function defineStates() {
    M.define({
      IDLE: {
        enter: () => {
          P.engine.clearPose();
          P.engine.setEmotion(P.routine.ambientEmotion(T.now(), idleSeconds));
        }
      },
      ATTENTION: { enter: () => P.engine.setEmotion('curious') },
      ENTERING:  { enter: () => P.engine.setEmotion('curious') },
      INTERACTING: {
        // A small held lean makes the pet read as leaning into the conversation.
        enter: () => P.engine.setPose({ ty: -2, sx: 1.008, sy: 1.008 }),
        exit:  () => P.engine.clearPose()
      },
      REACTING:    { enter: () => {} },
      EXITING:     { enter: () => P.engine.clearPose() },
      SLEEPING:    { enter: () => { P.engine.clearPose(); P.engine.setEmotion('sleepy'); } },
      QUIET:       { enter: () => { P.engine.clearPose(); P.engine.setEmotion('neutral'); } },
      BUSY:        { enter: () => { P.engine.clearPose(); P.engine.setEmotion('neutral'); } },
      CELEBRATING: { enter: () => P.engine.setEmotion('celebrating') }
    });
  }

  /** Return the pet to whatever it should be doing when nobody needs it. */
  function settle() {
    // While the pet is being held, or still has something on screen, leave it
    // alone. Background timers used to reset the mood underneath an open
    // message; with longer dwell times that window is wide enough to notice.
    if (P.physics.isHeld()) return;
    if (P.bubble.isOpen()) return;
    const now = T.now();
    const target = P.routine.ambientState({
      night: P.routine.isNight(now),
      paused: P.governor.isPaused()
    });

    if (!M.is(target) && !M.to(target, {})) M.to(target, {}, { force: true });
    // A reaction the user caused (a drop, a treat) owns the mood until it has
    // had time to play out.
    if (now >= moodHoldUntil) P.engine.setEmotion(P.routine.ambientEmotion(now, idleSeconds));
    updateTrayPauseLabel();
    P.hits.refresh();
  }

  function updateTrayPauseLabel() {
    Bridge.call('shell.setPauseLabel', { label: P.governor.pausedLabel() }).catch(() => {});
  }

  /* ------------------------------------------------------------ sliding away

     The pet is not permanent furniture. Two minutes untouched and it takes
     itself off the bottom of the screen; it slides back the moment it has
     something to say, or the moment you ask for it. */

  function touched() {
    lastInteractionAt = Date.now();
    P.governor.markSeen();
  }

  function maybeSlideAway() {
    if (!visible || autoHideInFlight) return;
    const should = P.routine.shouldSlideAway({
      idleMs: Date.now() - lastInteractionAt,
      engaged: M.isEngaged(),
      bubbleOpen: P.bubble.isOpen(),
      held: P.physics.isHeld(),
      moving: P.world.isMoving()
    });
    if (!should) return;
    autoHideInFlight = true;
    Bridge.call('pet.autoHide').catch(() => { autoHideInFlight = false; });
  }

  /** Bring the pet back on screen and wait for the slide to land. */
  async function ensureVisible() {
    if (visible) { touched(); return true; }
    const allowed = await Bridge.call('pet.ensureVisible').catch(() => false);
    if (!allowed) return false;          // the user hid it deliberately
    touched();
    await new Promise(r => setTimeout(r, 580));   // matches the slide duration
    return true;
  }

  /* ---------------------------------------------------------- test a reminder

     Shows a wellbeing nudge right now, bypassing the schedule and the quiet
     hours, without disturbing when the real one is next due. Reachable from the
     menu bar and from each row in Settings → Wellbeing. */

  function fireTestReminder(id) {
    const rem = P.reminders.byId(id) || P.reminders.list().find(r => r.enabled) || P.reminders.list()[0];
    if (!rem) return false;
    if (P.bubble.isOpen()) P.bubble.close();
    return P.dialogs.reminder(
      { reminder: rem, state: P.reminders.state(rem.id), due: T.now(), overdueBy: 0 },
      { userInitiated: true, test: true });
  }

  /* There used to be a small amber dot here — shown when a reminder was due
     but held back by the interruption rules. It was wordless, it was not
     clickable (it sat outside the reported hit rects, in the click-through
     region), and it left the pet standing on screen apparently having turned
     up to say nothing. If the pet cannot speak yet, it should be quiet and out
     of the way; the nudge still arrives once the gap has passed. */

  /* ------------------------------------------------------------------ tick */

  async function tick() {
    try {
      idleSeconds = await Bridge.call('system.idleSeconds').catch(() => 0) || 0;

      if (P.routine.checkDayRollover()) {
        // A fresh day: reset the pet's mood and let the morning ritual fire.
        settle();
      }

      // Ambient mood tracking even when nothing is due.
      if (!M.isEngaged() && T.now() >= moodHoldUntil && !P.physics.isHeld()) {
        const want = P.routine.ambientEmotion(T.now(), idleSeconds);
        if (P.engine.getEmotion() !== want) P.engine.setEmotion(want);
        // Reconcile the resting state — including out of QUIET once a pause
        // has expired, which nothing used to do.
        const target = P.routine.ambientState({
          night: P.routine.isNight(T.now()),
          paused: P.governor.isPaused()
        });
        if (!M.is(target) && !M.to(target, {})) M.to(target, {}, { force: true });
      }

      // Someone who hasn't touched the machine in a while isn't there to nudge —
      // but the pet carries on living either way. This only gates interruptions,
      // never the animation.
      if (idleSeconds > 8 * 60) {
        P.world.start();
        maybeSlideAway();
        P.events.emit(P.events.NAMES.USER_IDLE, { idleSeconds });
        return;
      }

      const decision = P.routine.decide(T.now(), idleSeconds);
      if (!decision) { maybeSlideAway(); return; }

      const gate = P.governor.canInterrupt({ kind: decision.kind });
      if (!gate.ok) {
        // Held back by the interruption rules. Say and show nothing — it will
        // come round again once the gap has passed.
        maybeSlideAway();
        return;
      }

      await P.dialogs.run(decision, {});
    } catch (e) {
      console.error('[tick]', e);
    }
  }

  function startTicking() {
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 15000);
    setTimeout(tick, 2500);
  }

  /* --------------------------------------------------------------- character */

  async function loadCharacter() {
    const url = P.store.characterURL();
    const ch = P.store.character();
    if (!url) {
      document.body.classList.add('no-character');
      P.store.runtime().characterMissing = false;
      return;
    }
    const ok = await P.engine.setCharacter(url, ch.aspect);
    P.store.runtime().characterMissing = !ok;
    P.engine.setSize(ch.size || 140);
    P.hits.refresh();
  }

  /* ------------------------------------------------------------ shell events */

  function wireShell() {
    Bridge.on('stage', (s) => { P.engine.setStage(s); P.world.onStage(s); });

    Bridge.on('pet:placed', () => P.world.settleToGround());

    Bridge.on('state:changed', async (p) => {
      const before = P.store.character();
      const beforeKey = `${before.id}:${before.version || 1}:${before.size}`;
      P.store.adopt(p.state);
      const after = P.store.character();
      const afterKey = `${after.id}:${after.version || 1}:${after.size}`;

      P.engine.applyAnimSettings();
      P.world.applySettings();
      if (beforeKey !== afterKey) await loadCharacter();
      settle();
    });

    Bridge.on('screens:changed', () => {
      P.hits.refresh();
      // A display change moves the floor; put the pet back on it.
      P.world.settleToGround();
    });

    /* The shell is the single authority on visibility. Clearing the in-flight
       guard here — rather than in each of the half-dozen paths that can bring
       the pet back — is what stops it getting wedged. Previously any menu-bar
       action re-showed the pet without clearing the flag, and the pet then
       never auto-hid again for the rest of the session. */
    Bridge.on('pet:visible', (p) => {
      visible = !!(p && p.visible);
      autoHideInFlight = false;
      if (visible) touched();           // back on screen: restart the idle clock
    });

    Bridge.on('pet:physicsPause', (p) => P.world.setPaused(!!(p && p.paused)));

    // Leaving: pack up whatever is open and duck as it goes.
    Bridge.on('pet:hiding', () => {
      P.bubble.close();
      P.engine.clearPose();
      P.engine.play('slideOut', { dir: 'down' });
    });

    // Arriving: land, then stretch.
    Bridge.on('pet:showing', () => {
      P.engine.setEmotion('curious');
      P.engine.play('slideIn', { dir: 'up' });
      setTimeout(() => {
        if (!M.isEngaged()) { P.engine.play('tinyHop', { gain: 0.8 }); settle(); }
      }, 520);
    });

    Bridge.on('system:wake', () => {
      // Everything is derived from wall clock, so a wake is just a re-evaluate.
      P.routine.checkDayRollover();
      P.world.settleToGround();
      settle();
      tick();
    });

    Bridge.on('system:sleep', () => { P.store.saveNow(); });

    Bridge.on('system:clockChanged', () => {
      P.routine.checkDayRollover();
      settle();
    });

    Bridge.on('system:quitting', () => P.store.saveNow());

    // "Talk to your pet now" — the on-demand way in, independent of the
    // check-in frequency. Brings the pet over and opens the checklist.
    Bridge.on('shell:summon', () => {
      touched();
      P.engine.play('popIn');
      if (!P.bubble.isOpen()) setTimeout(() => P.dialogs.checklist({ kind: 'summon' }), 180);
    });

    Bridge.on('shell:testReminder', async (p) => {
      await ensureVisible();
      touched();
      fireTestReminder(p && p.id);
    });

    Bridge.on('shell:treats', async () => {
      await ensureVisible();
      touched();
      if (!P.bubble.isOpen()) P.play.openTreatTray();
    });

    Bridge.on('shell:checkinNow', async () => {
      await ensureVisible();
      touched();
      if (P.bubble.isOpen()) return;
      P.store.runtime().lastCheckinAt = P.time.now();
      P.dialogs.checkin({ userInitiated: true });
    });

    Bridge.on('shell:addTask', async () => { await ensureVisible(); touched(); P.dialogs.addTask(); });
    Bridge.on('shell:showToday', async () => { await ensureVisible(); touched(); P.dialogs.showToday(); });

    Bridge.on('shell:togglePause', () => {
      if (P.governor.isPaused()) {
        P.governor.resume();
        P.dialogs.present({ title: 'Back on duty 👋', body: '', autoDismissMs: P.dialogs.dwellMs(),
                            onAutoDismiss: () => P.dialogs.retreat(null, 'neutral') },
                           { userInitiated: true, emotion: 'happy', skipAnnounce: true });
      } else {
        P.governor.pauseFor(60);
        P.dialogs.present({ title: 'Paused for an hour.', body: 'I’ll be quiet.', autoDismissMs: P.dialogs.dwellMs(),
                            onAutoDismiss: () => P.dialogs.retreat(null, 'neutral') },
                           { userInitiated: true, emotion: 'neutral', skipAnnounce: true });
      }
      settle();
    });

    Bridge.on('shell:pauseToday', () => {
      P.governor.pauseToday();
      P.dialogs.present({ title: 'Quiet for the rest of today.', body: 'See you tomorrow.',
                          autoDismissMs: P.dialogs.dwellMs(), onAutoDismiss: () => P.dialogs.retreat(null, 'neutral') },
                         { userInitiated: true, emotion: 'neutral', skipAnnounce: true });
      settle();
    });

    Bridge.on('shell:menuOpened', () => P.governor.markSeen());

    Bridge.on('ui:previewEvent', (p) => {
      if (!p || !p.event) return;
      if (p.event === 'celebration') { P.dialogs.celebrate(); setTimeout(() => settle(), 2200); return; }
      if (P.presets.oneshot[p.event]) P.engine.play(p.event, { gain: 1.1 });
    });

    Bridge.on('ui:onboardingComplete', async () => {
      const fresh = await Bridge.call('state.get');
      P.store.adopt(fresh);
      P.engine.applyAnimSettings();
      await loadCharacter();
      settle();
      // Give the user a beat to see their character land, then start the day.
      setTimeout(() => {
        P.routine.checkDayRollover();
        P.dialogs.morningCheckin({ userInitiated: true });
      }, 1400);
    });

    // The character file vanished mid-session.
    P.events.on('CHARACTER_MISSING', () => {
      P.store.runtime().characterMissing = true;
      P.store.save();
    });

    // Persist the resting spot once, after the body has actually settled,
    // rather than on every frame of a throw or a wander.
    P.events.on('LANDED', () => {
      clearTimeout(restTimer);
      restTimer = setTimeout(() => {
        if (!P.world.isMoving()) Bridge.call('pet.persistPosition').catch(() => {});
      }, 900);
    });

    P.events.on('GOVERNOR_CHANGED', () => updateTrayPauseLabel());
    P.events.on('USER_RETURNED', () => touched());
    P.events.on('GOVERNOR_CHANGED', () => touched());

    // The shell tells us when the user hid or showed it by hand, so an explicit
    // hide is respected rather than being undone by the next nudge.
    Bridge.on('pet:hiddenByUser', () => { autoHideInFlight = false; });
  }

  /* ------------------------------------------------------------------- boot */

  let booted = false;
  async function boot() {
    if (booted) return;
    booted = true;
    els = {
      char: document.getElementById('char'),
      motion: document.getElementById('motion'),
      anchor: document.getElementById('anchor'),
      shadow: document.getElementById('shadow'),
      fallback: document.getElementById('fallback'),
      bubble: document.getElementById('bubble'),
      confetti: document.getElementById('confetti'),
      fx: document.getElementById('fx')
    };

    const bootstrap = await Bridge.call('shell.ready');
    P.store.init(bootstrap);

    P.engine.mount({ char: els.char, motion: els.motion, anchor: els.anchor, shadow: els.shadow });
    P.engine.setPoseProvider(P.physics.pose);
    P.bubble.mount(els.bubble);
    P.confetti.mount(els.confetti);
    P.play.mount(els.fx);

    if (bootstrap.stage) P.engine.setStage(bootstrap.stage);

    defineStates();
    installDrag();
    wireShell();
    P.world.applySettings();

    await loadCharacter();

    P.routine.checkDayRollover();
    touched();
    P.events.emit(P.events.NAMES.APP_START, {});

    settle();
    startTicking();

    // A reminder queued from elsewhere (e.g. the settings window asked for one
    // while the pet was busy) is consumed exactly once.
    const queued = P.store.runtime().testReminderQueued;
    if (queued) {
      // Null, not delete. State reaches disk as a deep merge, and a merge can
      // only overwrite keys that are *present* in the patch — an absent key
      // means "unchanged". Deleting left the flag on disk forever, so a queued
      // reminder re-fired on every single launch.
      P.store.runtime().testReminderQueued = null;
      P.store.save();
      setTimeout(() => fireTestReminder(queued === true ? null : queued), 1100);
    }

    // A quiet hello on launch — a single small motion, no bubble.
    if (P.store.get().onboarded) {
      setTimeout(() => { if (!M.isEngaged()) P.engine.play('popIn'); }, 260);
    }

    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && P.bubble.isOpen()) {
        const spec = P.bubble.spec;
        if (spec && spec.onDismiss) spec.onDismiss(); else P.dialogs.retreat(null, 'neutral');
      }
    });

    // Anything that changes size/position needs the hit rects re-published.
    window.addEventListener('resize', () => P.hits.refresh());
  }

  const petVisible = () => visible;

  /** Keep the current emotion for `ms`, whatever the schedule thinks. */
  function holdMood(ms) { moodHoldUntil = Math.max(moodHoldUntil, T.now() + ms); }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();

  return { settle, petVisible, tick, loadCharacter, holdMood,
           fireTestReminder, ensureVisible, touched, maybeSlideAway };
})();
