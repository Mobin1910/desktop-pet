/* Wellbeing reminder engine.

   Recurring, windowed, snoozeable — and it backs off on its own. If you ignore
   water three times in a row, water starts asking less often instead of more.
   That backoff is the difference between a companion and a nag. */
window.P = window.P || {};

P.reminders = (function () {
  const T = P.time;

  /* ignoreStreak -> interval multiplier. Grows gently, then gives up for the day. */
  function backoffFactor(streak) {
    if (streak <= 1) return 1;
    if (streak <= 3) return 1.6;
    if (streak <= 5) return 2.5;
    return Infinity;            // stand down until tomorrow
  }

  function list() { return P.store.get().wellbeing || []; }

  function state(id) {
    const r = P.store.runtime();
    r.reminders = r.reminders || {};
    if (!r.reminders[id]) {
      r.reminders[id] = { lastFiredAt: null, lastActionAt: null, snoozeUntil: null,
                          ignoreStreak: 0, skipDay: null, doneDays: {} };
    }
    return r.reminders[id];
  }

  /** The next reminder that is genuinely due, or null. */
  function nextDue(now) {
    const ts = now || T.now();
    const today = T.dayKey(ts);
    const mins = T.minutesOfDay(ts);

    const candidates = [];
    for (const r of list()) {
      if (!r.enabled) continue;
      const s = state(r.id);
      if (s.skipDay === today) continue;
      if (s.snoozeUntil && ts < s.snoozeUntil) continue;

      const from = T.parseHM(r.from, 10 * 60);
      const to = T.parseHM(r.to, 18 * 60);
      if (!T.withinWindow(mins, from, to)) continue;

      const factor = backoffFactor(s.ignoreStreak || 0);
      if (factor === Infinity) continue;

      const interval = Math.max(5, Number(r.everyMinutes) || 60) * factor * 60000;

      // Base the next due time on the last real interaction; fall back to the
      // start of today's window so a mid-day launch doesn't fire instantly.
      const windowStart = T.atMinutes(ts, from);
      const base = Math.max(s.lastActionAt || 0, s.lastFiredAt || 0, windowStart);
      const due = base + interval;

      if (ts >= due) candidates.push({ reminder: r, state: s, due, overdueBy: ts - due });
    }

    if (!candidates.length) return null;
    // Whichever has been waiting longest.
    candidates.sort((a, b) => b.overdueBy - a.overdueBy);
    return candidates[0];
  }

  /** Record that we showed it. */
  function fired(id) {
    const s = state(id);
    s.lastFiredAt = T.now();
    P.store.save();
  }

  function done(id) {
    const s = state(id);
    const today = T.dayKey();
    s.lastActionAt = T.now();
    s.snoozeUntil = null;
    s.ignoreStreak = 0;
    s.doneDays = s.doneDays || {};
    s.doneDays[today] = (s.doneDays[today] || 0) + 1;
    // Keep only a fortnight of history — this is for a Friday recap, not analytics.
    const cutoff = T.addDays(today, -14);
    for (const k of Object.keys(s.doneDays)) if (k < cutoff) delete s.doneDays[k];
    P.store.save();
    P.events.emit(P.events.NAMES.REMINDER_DONE, { id });
  }

  function later(id) {
    const s = state(id);
    const mins = Number(P.store.prefs().snoozeMinutes) || 15;
    s.snoozeUntil = T.now() + mins * 60000;
    s.ignoreStreak = (s.ignoreStreak || 0) + 1;
    P.store.save();
    P.events.emit(P.events.NAMES.USER_SNOOZED, { id, minutes: mins });
    return mins;
  }

  function skip(id) {
    const s = state(id);
    s.skipDay = T.dayKey();
    s.ignoreStreak = (s.ignoreStreak || 0) + 1;
    s.snoozeUntil = null;
    P.store.save();
  }

  /** Shown but never answered. Counts toward backoff, silently. */
  function ignored(id) {
    const s = state(id);
    s.ignoreStreak = (s.ignoreStreak || 0) + 1;
    s.snoozeUntil = T.now() + 20 * 60000;   // don't re-ask immediately
    P.store.save();
  }

  /** True if this reminder has been ignored enough that we should say so kindly. */
  /* Three unanswered asks is "several" — matches the voice's letting-go stage. */
  function isBackingOff(id) { return (state(id).ignoreStreak || 0) >= 3; }

  function byId(id) { return list().find(r => r.id === id) || null; }

  function doneToday() {
    const today = T.dayKey();
    let n = 0;
    for (const r of list()) {
      const s = state(r.id);
      n += (s.doneDays && s.doneDays[today]) || 0;
    }
    return n;
  }

  /** New day: clear per-day flags so everything starts fresh and forgiving. */
  function resetForNewDay() {
    const r = P.store.runtime();
    r.reminders = r.reminders || {};
    for (const id of Object.keys(r.reminders)) {
      const s = r.reminders[id];
      s.skipDay = null;
      s.snoozeUntil = null;
      s.ignoreStreak = 0;      // no grudges carried between days
      s.lastFiredAt = null;
      s.lastActionAt = null;
    }
    P.store.save();
  }

  /* ------------------------------------------------------------ management */

  function upsert(def) {
    const arr = list();
    const i = arr.findIndex(r => r.id === def.id);
    if (i === -1) arr.push(def); else arr[i] = Object.assign(arr[i], def);
    P.store.save();
  }

  function remove(id) {
    const s = P.store.get();
    s.wellbeing = list().filter(r => r.id !== id);
    delete (P.store.runtime().reminders || {})[id];
    P.store.save();
  }

  return { list, byId, nextDue, fired, done, later, skip, ignored, isBackingOff,
           doneToday, resetForNewDay, upsert, remove, state, backoffFactor };
})();
