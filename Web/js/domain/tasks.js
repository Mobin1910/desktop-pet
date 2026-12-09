/* Task engine.

   Deliberately thin: a title, a day, a status. No projects, tags, priorities or
   subtasks — the mental model is only ever "what do I want to get done today?"

   The one piece of real logic here is carry-forward, which exists to stop an
   overdue list from ever forming. */
window.P = window.P || {};

P.tasks = (function () {
  const T = P.time;
  const U = P.util;

  const STATUS = { OPEN: 'open', DONE: 'done', DROPPED: 'dropped' };

  /* Anything open and older than this quietly leaves the active list. The point
     is that reopening the app after a bad week never greets you with a wall. */
  const STALE_DAYS = 8;
  const NAG_AFTER_CARRIES = 3;

  function all() { return P.store.get().tasks; }

  function add(title, opts) {
    const o = opts || {};
    const clean = String(title || '').trim().replace(/\s+/g, ' ');
    if (!clean) return null;
    const today = T.dayKey();
    const task = {
      id: U.uid('t'),
      title: clean.slice(0, 160),
      createdDate: today,
      createdAt: T.now(),
      targetDate: o.targetDate || today,
      status: STATUS.OPEN,
      completionDate: null,
      completedAt: null,
      carriedForwardCount: 0,
      reminderTime: o.reminderTime == null ? null : o.reminderTime,
      source: o.source || 'chat'
    };
    all().push(task);
    P.store.save();
    P.events.emit(P.events.NAMES.TASK_ADDED, { task });
    return task;
  }

  function addMany(titles, opts) {
    const made = [];
    for (const t of titles) {
      const task = add(t, opts);
      if (task) made.push(task);
    }
    return made;
  }

  function byId(id) { return all().find(t => t.id === id) || null; }

  function complete(id) {
    const t = byId(id);
    if (!t || t.status === STATUS.DONE) return null;
    t.status = STATUS.DONE;
    t.completionDate = T.dayKey();
    t.completedAt = T.now();
    P.store.save();
    P.events.emit(P.events.NAMES.TASK_COMPLETED, { task: t });
    if (!openForToday().length && doneForToday().length) {
      P.events.emit(P.events.NAMES.ALL_DONE, { count: doneForToday().length });
    }
    return t;
  }

  function reopen(id) {
    const t = byId(id);
    if (!t) return null;
    t.status = STATUS.OPEN;
    t.completionDate = null;
    t.completedAt = null;
    P.store.save();
    return t;
  }

  function drop(id) {
    const t = byId(id);
    if (!t) return null;
    t.status = STATUS.DROPPED;
    t.droppedAt = T.now();
    P.store.save();
    P.events.emit(P.events.NAMES.TASK_DROPPED, { task: t });
    return t;
  }

  function move(id, dayKeyOrOffset) {
    const t = byId(id);
    if (!t) return null;
    const target = typeof dayKeyOrOffset === 'number'
      ? T.addDays(T.dayKey(), dayKeyOrOffset)
      : dayKeyOrOffset;
    t.targetDate = target;
    t.status = STATUS.OPEN;
    P.store.save();
    P.events.emit(P.events.NAMES.TASK_MOVED, { task: t, to: target });
    return t;
  }

  /* ------------------------------------------------------------- selectors */

  function forDay(key) {
    const k = key || T.dayKey();
    return all().filter(t => t.status !== STATUS.DROPPED && t.targetDate === k);
  }
  function forToday() { return forDay(T.dayKey()); }
  function openForToday() { return forToday().filter(t => t.status === STATUS.OPEN); }
  function doneForToday() { return forToday().filter(t => t.status === STATUS.DONE); }

  /** Open tasks whose target day is already in the past. */
  function overdue() {
    const today = T.dayKey();
    return all().filter(t => t.status === STATUS.OPEN && t.targetDate < today);
  }

  function completedBetween(fromKey, toKey) {
    return all().filter(t => t.status === STATUS.DONE && t.completionDate &&
                             t.completionDate >= fromKey && t.completionDate <= toKey);
  }

  /** Tasks we have been dragging around for a while — worth asking about. */
  function chronic() {
    return openForToday().filter(t => t.carriedForwardCount >= NAG_AFTER_CARRIES);
  }

  /* --------------------------------------------------------------- matching */

  /* Chosen against the real phrasings in the tests: a genuine reference scores
     ~0.8+, while a single incidental shared word ("send report" vs "Send
     invoice") lands at 0.5 and is correctly rejected — better to ask than to
     tick off the wrong thing. */
  const MATCH_THRESHOLD = 0.55;

  /** Best fuzzy match for a phrase like "the presentation". */
  function find(phrase, pool) {
    const list = pool || forToday();
    let best = null, bestScore = 0;
    for (const t of list) {
      const s = U.similarity(phrase, t.title);
      if (s > bestScore) { bestScore = s; best = t; }
    }
    return bestScore >= MATCH_THRESHOLD ? { task: best, score: bestScore } : null;
  }

  function findAll(phrase, pool) {
    const list = pool || forToday();
    return list
      .map(t => ({ task: t, score: U.similarity(phrase, t.title) }))
      .filter(r => r.score >= MATCH_THRESHOLD)
      .sort((a, b) => b.score - a.score);
  }

  /* --------------------------------------------------------- carry forward */

  /**
   * Move yesterday's unfinished work onto today.
   * @param auto  when true, do it silently (the user opted into carry-forward)
   * @returns {carried:Task[], stale:Task[], chronic:Task[]}
   */
  function carryForward(auto) {
    const today = T.dayKey();
    const carried = [], stale = [], chronicList = [];

    for (const t of all()) {
      if (t.status !== STATUS.OPEN) continue;
      if (t.targetDate >= today) continue;

      const age = T.daysBetween(t.targetDate, today);

      // Nothing accumulates forever. Old, untouched items leave quietly and
      // stay recoverable in the data file rather than nagging from the list.
      if (age > STALE_DAYS) {
        t.status = STATUS.DROPPED;
        t.droppedReason = 'aged-out';
        t.droppedAt = T.now();
        stale.push(t);
        continue;
      }

      if (!auto) continue;

      t.targetDate = today;
      t.carriedForwardCount = (t.carriedForwardCount || 0) + 1;
      carried.push(t);
      if (t.carriedForwardCount >= NAG_AFTER_CARRIES) chronicList.push(t);
    }

    if (carried.length || stale.length) P.store.save();
    return { carried, stale, chronic: chronicList };
  }

  /* ------------------------------------------------------------- reporting */

  function weekStats(ts) {
    const now = ts || T.now();
    const todayKey = T.dayKey(now);
    // Week starts Monday.
    const wd = T.weekday(now);
    const back = wd === 0 ? 6 : wd - 1;
    const from = T.addDays(todayKey, -back);
    const done = completedBetween(from, todayKey);

    let reminderDone = 0;
    const rt = P.store.runtime().reminders || {};
    for (const id of Object.keys(rt)) {
      const hist = rt[id].doneDays || {};
      for (const k of Object.keys(hist)) {
        if (k >= from && k <= todayKey) reminderDone += hist[k];
      }
    }
    return { from, to: todayKey, completed: done.length, tasks: done, reminderDone };
  }

  function dayStats(key) {
    const k = key || T.dayKey();
    const list = forDay(k);
    return {
      total: list.length,
      done: list.filter(t => t.status === STATUS.DONE).length,
      open: list.filter(t => t.status === STATUS.OPEN).length
    };
  }

  return { STATUS, STALE_DAYS, NAG_AFTER_CARRIES, MATCH_THRESHOLD,
           all, add, addMany, byId, complete, reopen, drop, move,
           forDay, forToday, openForToday, doneForToday, overdue, completedBetween, chronic,
           find, findAll, carryForward, weekStats, dayStats };
})();
