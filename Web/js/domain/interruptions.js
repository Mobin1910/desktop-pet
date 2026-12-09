/* The interruption governor — the thing that stops the pet becoming a problem.

   Nothing that wants the user's attention gets it without asking here first.
   Every rule is a hard gate, not a suggestion:

     · quiet hours / active hours
     · minimum spacing between interruptions
     · a hard ceiling per rolling hour
     · snooze, skip, pause-for-an-hour, pause-for-today, "I'm busy"

   If the pet is ever annoying, this is the single file to look at. */
window.P = window.P || {};

P.governor = (function () {
  const T = P.time;

  function rt() {
    const r = P.store.runtime();
    r.interruptions = r.interruptions || [];
    return r;
  }

  /* ------------------------------------------------------------------ gates */

  /**
   * @param opts { userInitiated: bool, kind: string }
   * @returns {ok:boolean, reason:string}
   */
  function canInterrupt(opts) {
    const o = opts || {};
    const now = T.now();
    const p = P.store.prefs();
    const r = rt();

    // The user asking for the pet always wins.
    if (o.userInitiated) return { ok: true, reason: 'user' };

    if (r.busyMode) return { ok: false, reason: 'busy' };
    if (r.pausedForDay === T.dayKey(now)) return { ok: false, reason: 'paused-today' };
    if (r.pausedUntil && now < r.pausedUntil) return { ok: false, reason: 'paused' };

    if (p.quietHoursEnabled !== false) {
      const mins = T.minutesOfDay(now);
      const from = T.parseHM(p.activeHoursStart, 9 * 60);
      const to = T.parseHM(p.activeHoursEnd, 21 * 60);
      if (!T.withinWindow(mins, from, to)) return { ok: false, reason: 'quiet-hours' };
    }

    const gapMin = Number(p.minMinutesBetweenInterruptions) || 0;
    if (r.lastInterruptionAt && now - r.lastInterruptionAt < gapMin * 60000) {
      return { ok: false, reason: 'too-soon' };
    }

    const max = Number(p.maxInterruptionsPerHour) || 3;
    if (recentCount(now) >= max) return { ok: false, reason: 'hourly-cap' };

    return { ok: true, reason: 'ok' };
  }

  function recentCount(now) {
    const r = rt();
    const cutoff = (now || T.now()) - 3600000;
    r.interruptions = r.interruptions.filter(ts => ts > cutoff);
    return r.interruptions.length;
  }

  /** Call once an interruption has actually been shown. */
  function record(kind) {
    const now = T.now();
    const r = rt();
    r.interruptions.push(now);
    r.lastInterruptionAt = now;
    r.lastInterruptionKind = kind || null;
    recentCount(now);
    P.store.save();
  }

  /* ---------------------------------------------------------------- pausing */

  function pauseFor(minutes) {
    const r = rt();
    r.pausedUntil = T.now() + minutes * 60000;
    r.pausedForDay = null;
    P.store.save();
    P.events.emit('GOVERNOR_CHANGED', { paused: true });
    return r.pausedUntil;
  }

  function pauseToday() {
    const r = rt();
    r.pausedForDay = T.dayKey();
    r.pausedUntil = null;
    P.store.save();
    P.events.emit('GOVERNOR_CHANGED', { paused: true });
  }

  function resume() {
    const r = rt();
    r.pausedUntil = null;
    r.pausedForDay = null;
    r.busyMode = false;
    P.store.save();
    P.events.emit('GOVERNOR_CHANGED', { paused: false });
  }

  function setBusy(on) {
    const r = rt();
    r.busyMode = !!on;
    P.store.save();
    P.events.emit('GOVERNOR_CHANGED', { paused: !!on });
  }

  function isPaused() {
    const r = rt();
    const now = T.now();
    return !!(r.busyMode || r.pausedForDay === T.dayKey(now) || (r.pausedUntil && now < r.pausedUntil));
  }

  /** Short label for the menu bar. */
  function pausedLabel() {
    const r = rt();
    const now = T.now();
    if (r.busyMode) return 'while you’re busy';
    if (r.pausedForDay === T.dayKey(now)) return 'for today';
    if (r.pausedUntil && now < r.pausedUntil) {
      const mins = Math.max(1, Math.round((r.pausedUntil - now) / 60000));
      return `for ${mins} more min`;
    }
    return null;
  }

  /* ------------------------------------------------------- idle / presence */

  function markSeen() {
    const r = rt();
    r.lastSeenAt = T.now();
    r.lastSeenDay = T.dayKey();
  }

  function minutesSinceSeen() {
    const r = rt();
    if (!r.lastSeenAt) return 0;
    return (T.now() - r.lastSeenAt) / 60000;
  }

  return { canInterrupt, record, recentCount, pauseFor, pauseToday, resume,
           setBusy, isPaused, pausedLabel, markSeen, minutesSinceSeen };
})();
