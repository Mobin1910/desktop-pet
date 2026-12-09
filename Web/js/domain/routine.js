/* Daily routine scheduler.

   One `tick()` decides what — if anything — the pet should do right now. All
   scheduling is derived from wall-clock time and a few "already did this today"
   markers, so it survives sleep, a mid-day launch, two launches in one day, a
   timezone change, or the app being closed for a week. */
window.P = window.P || {};

P.routine = (function () {
  const T = P.time;

  function marks() {
    const r = P.store.runtime();
    r.marks = r.marks || {};
    return r.marks;
  }

  const didToday = (key) => marks()[key] === T.dayKey();
  function markDone(key) { marks()[key] = T.dayKey(); P.store.save(); }

  /* ------------------------------------------------------------- sessions */

  function session() {
    const s = P.store.get();
    const today = T.dayKey();
    let cur = s.sessions.find(x => x.date === today);
    if (!cur) {
      cur = { date: today, startTime: T.now(), endTime: null,
              tasksCreated: 0, tasksCompleted: 0, tasksCarriedForward: 0, launches: 0 };
      s.sessions.push(cur);
      // Six weeks of history is plenty for a weekly recap.
      if (s.sessions.length > 45) s.sessions.splice(0, s.sessions.length - 45);
    }
    return cur;
  }

  function bumpSession(field, n) {
    const cur = session();
    cur[field] = (cur[field] || 0) + (n == null ? 1 : n);
    P.store.save();
  }

  /* ------------------------------------------------------------ day change */

  /** Called on launch and whenever a tick notices the date has moved. */
  function onNewDay(prevDay) {
    const r = P.store.runtime();
    const today = T.dayKey();

    P.reminders.resetForNewDay();

    /* Did yesterday end with nothing outstanding? This has to be measured
       *before* carry-forward runs, because carrying tasks onto today would
       otherwise empty yesterday's open count and make every day look clean. */
    const prevStats = prevDay ? P.tasks.dayStats(prevDay) : null;
    const clearedYesterday = !!(prevStats && prevStats.total > 0 && prevStats.open === 0);

    const prefs = P.store.prefs();
    const result = P.tasks.carryForward(prefs.carryForwardEnabled !== false);

    r.pausedForDay = null;
    r.pausedUntil = null;
    r.busyMode = false;
    r.pendingCarry = result.carried.map(t => t.id);
    r.pendingChronic = result.chronic.map(t => t.id);
    r.agedOut = result.stale.length;
    // A finished day earns a genuinely blank one. Nothing to carry, and the
    // morning greeting says so instead of asking about leftovers.
    r.freshStart = clearedYesterday && !result.carried.length;
    r.prevDayDone = prevStats ? prevStats.done : 0;

    if (result.carried.length) bumpSession('tasksCarriedForward', result.carried.length);

    r.lastSeenDay = today;
    const gap = prevDay ? T.daysBetween(prevDay, today) : 0;
    r.awayDays = gap > 1 ? gap : 0;

    session().launches = (session().launches || 0) + 1;
    P.store.save();
    return result;
  }

  function checkDayRollover() {
    const r = P.store.runtime();
    const today = T.dayKey();
    if (r.lastSeenDay !== today) {
      const prev = r.lastSeenDay;
      onNewDay(prev);
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------ time phases */

  const dayEndMinutes = () => T.parseHM(P.store.prefs().dayEndTime, 22 * 60 + 30);
  const activeStart = () => T.parseHM(P.store.prefs().activeHoursStart, 9 * 60);
  const activeEnd = () => T.parseHM(P.store.prefs().activeHoursEnd, 21 * 60);

  /** Are we in the wind-down window before the configured day end? */
  function inEndOfDayWindow(now) {
    const mins = T.minutesOfDay(now);
    const end = dayEndMinutes();
    return mins >= end - 25 && mins <= end + 90;
  }

  function isNight(now) {
    const mins = T.minutesOfDay(now);
    const end = dayEndMinutes();
    const start = activeStart();
    // Night runs from day-end to the start of active hours.
    return T.withinWindow(mins, (end + 1) % 1440, Math.max(0, start - 1));
  }

  /** What the character should feel like right now, absent any interaction.
      The pet keeps moving whether or not you are touching it — being alive is
      the point, so idleness does not wind the animation down. `reduceWhenIdle`
      exists for anyone who wants the old battery-saving behaviour back. */
  function ambientEmotion(now, idleSeconds) {
    if (isNight(now)) return 'sleepy';
    if (P.store.prefs().reduceWhenIdle && idleSeconds > 20 * 60) return 'dormant';
    return 'neutral';
  }

  /**
   * The resting state the machine should be in when nothing is happening.
   *
   * Pure, and used by both the tick loop and settle() so they can never
   * disagree. Previously the tick only ever reconciled SLEEPING and IDLE, so a
   * machine that entered QUIET during a pause stayed QUIET long after the pause
   * expired — and QUIET cannot reach ATTENTION, so every due reminder brought
   * the pet on screen and then failed to say anything.
   */
  function ambientState(ctx) {
    if (ctx.night) return 'SLEEPING';
    if (ctx.paused) return 'QUIET';
    return 'IDLE';
  }

  /* ------------------------------------------------------------------ tick */

  /**
   * @returns {kind: string, payload: object} | null
   *          The caller (dialogs) turns this into an actual interaction.
   */
  function decide(now, idleSeconds) {
    const ts = now || T.now();
    const prefs = P.store.prefs();

    // 1. Anything already on screen wins.
    if (P.machine.isEngaged()) return null;

    // 2. A missing character file is worth one gentle prompt.
    const r = P.store.runtime();
    if (r.characterMissing && !didToday('characterMissingAsked')) {
      return { kind: 'characterMissing' };
    }

    // 3. Morning check-in — the day's anchor. Fires on first sight of the user
    //    that day, whatever time that is (laptop opened at noon still counts).
    if (prefs.morningCheckinEnabled !== false && !didToday('morningCheckin')) {
      const mins = T.minutesOfDay(ts);
      const withinDay = mins >= Math.max(0, activeStart() - 90) && mins <= dayEndMinutes() - 45;
      if (withinDay) return { kind: 'morningCheckin' };
      // Too late in the day to start a morning ritual — skip it rather than
      // ambush the user at 11pm.
      if (mins > dayEndMinutes() - 45) markDone('morningCheckin');
    }

    // 4. End of day review. This comes before the celebrations because its
    //    window is short and it has to happen before the day is over, whereas
    //    Friday and payday have the whole afternoon. On a Friday evening you
    //    therefore get the review first, then the celebration on the next tick.
    if (inEndOfDayWindow(ts) && !didToday('endOfDay')) {
      return { kind: 'endOfDay' };
    }

    // 5. Payday and Friday: once a day, and only after the morning ritual.
    if (didToday('morningCheckin') || prefs.morningCheckinEnabled === false) {
      const salary = T.salaryDateFor(ts, Number(prefs.salaryDay) || 0);
      if (salary && salary === T.dayKey(ts) && !didToday('payday')) {
        return { kind: 'payday' };
      }
      if (prefs.fridayMode !== false && T.isFriday(ts) && !didToday('friday')) {
        // Saved for the afternoon so it lands as a finish line, and not so late
        // that it collides with winding down.
        const mins = T.minutesOfDay(ts);
        if (mins >= 13 * 60 && mins <= dayEndMinutes() - 30) {
          return { kind: 'friday' };
        }
      }
    }

    // 6. Wellbeing reminders.
    const due = P.reminders.nextDue(ts);
    if (due) return { kind: 'reminder', payload: due };

    // 7. Periodic progress check-in — only if there is something to check on.
    const openTasks = P.tasks.openForToday();
    if (openTasks.length && didToday('morningCheckin')) {
      const every = Math.max(30, Number(prefs.checkInFrequencyMinutes) || 180) * 60000;
      const last = r.lastCheckinAt || session().startTime || 0;
      if (ts - last >= every && !isNight(ts)) {
        return { kind: 'checkin' };
      }
    }

    return null;
  }

  /* ---------------------------------------------------------- sliding away */

  const autoHideMinutes = () => {
    const v = P.store.prefs().autoHideMinutes;
    return v == null ? 2 : Number(v);
  };

  /**
   * Should the pet take itself off screen?
   *
   * Pure so it can be tested. It refuses while anything is happening — a bubble
   * open, mid-conversation, being held, or still falling — because sliding away
   * underneath the user would be worse than staying.
   *
   * @param ctx { idleMs, engaged, bubbleOpen, held, moving, minutes }
   */
  function shouldSlideAway(ctx) {
    const minutes = ctx.minutes == null ? autoHideMinutes() : Number(ctx.minutes);
    if (!minutes || minutes <= 0) return false;      // 0 = stay put forever
    if (ctx.engaged || ctx.bubbleOpen || ctx.held || ctx.moving) return false;
    return ctx.idleMs >= minutes * 60000;
  }

  return { decide, checkDayRollover, onNewDay, session, bumpSession,
           shouldSlideAway, autoHideMinutes, ambientState,
           didToday, markDone, isNight, inEndOfDayWindow, ambientEmotion,
           dayEndMinutes, activeStart, activeEnd };
})();
