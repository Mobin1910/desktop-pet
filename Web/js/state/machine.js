/* The pet state machine.

   An explicit graph, not a pile of booleans. Every visible behaviour change
   goes through `to()`, which means there is exactly one place to reason about
   "can the pet interrupt right now?" and exactly one place where an animation
   is attached to a state. */
window.P = window.P || {};

P.machine = (function () {

  const S = {
    IDLE:        'IDLE',
    ATTENTION:   'ATTENTION',    // noticed you, hasn't spoken yet
    ENTERING:    'ENTERING',     // sliding in with something to say
    INTERACTING: 'INTERACTING',  // bubble open, waiting on you
    REACTING:    'REACTING',     // responding to what you just did
    EXITING:     'EXITING',      // retreating back to idle
    SLEEPING:    'SLEEPING',     // night time
    QUIET:       'QUIET',        // reminders paused / quiet hours
    BUSY:        'BUSY',         // "I'm busy" mode
    CELEBRATING: 'CELEBRATING'   // Friday / payday / everything done
  };

  /* Where each state is allowed to go next. */
  const GRAPH = {
    IDLE:        [S.ATTENTION, S.ENTERING, S.SLEEPING, S.QUIET, S.BUSY, S.CELEBRATING],
    ATTENTION:   [S.ENTERING, S.IDLE, S.QUIET, S.BUSY],
    ENTERING:    [S.INTERACTING, S.EXITING],
    INTERACTING: [S.INTERACTING, S.REACTING, S.EXITING, S.CELEBRATING],
    REACTING:    [S.INTERACTING, S.EXITING, S.CELEBRATING],
    EXITING:     [S.IDLE, S.SLEEPING, S.QUIET, S.BUSY],
    SLEEPING:    [S.IDLE, S.ATTENTION, S.ENTERING, S.QUIET],
    QUIET:       [S.IDLE, S.SLEEPING, S.ENTERING],   // ENTERING: user-initiated only
    BUSY:        [S.IDLE, S.ENTERING],
    CELEBRATING: [S.INTERACTING, S.EXITING, S.IDLE]
  };

  let current = S.IDLE;
  let context = {};
  const handlers = {};        // state -> {enter, exit}
  const watchers = new Set();
  const history = [];

  function define(map) {
    for (const k of Object.keys(map)) handlers[k] = map[k];
  }

  function can(next) {
    if (next === current) return next === S.INTERACTING;   // allow re-render in place
    return (GRAPH[current] || []).indexOf(next) !== -1;
  }

  /**
   * @param next  target state
   * @param ctx   arbitrary payload for the state's enter handler
   * @param opts  { force: true } to bypass the graph (used by the shell for
   *              hard resets like quitting or a manual summon)
   */
  function to(next, ctx, opts) {
    if (!S[next]) { console.warn('[machine] unknown state', next); return false; }
    if (!(opts && opts.force) && !can(next)) {
      console.log(`[machine] refused ${current} -> ${next}`);
      return false;
    }
    const prev = current;
    const prevCtx = context;

    try { if (handlers[prev] && handlers[prev].exit) handlers[prev].exit(ctx || {}, next); }
    catch (e) { console.error('[machine] exit handler', e); }

    current = next;
    context = ctx || {};
    history.push({ from: prev, to: next, at: Date.now() });
    if (history.length > 60) history.shift();

    try { if (handlers[next] && handlers[next].enter) handlers[next].enter(context, prev, prevCtx); }
    catch (e) { console.error('[machine] enter handler', e); }

    for (const w of Array.from(watchers)) { try { w(next, prev, context); } catch (e) { console.error(e); } }
    return true;
  }

  const is = (name) => current === name;
  const isAny = (...names) => names.indexOf(current) !== -1;

  /** True while the pet is mid-conversation and must not be interrupted. */
  function isEngaged() {
    return isAny(S.ATTENTION, S.ENTERING, S.INTERACTING, S.REACTING, S.EXITING, S.CELEBRATING);
  }

  /** True when a nudge is allowed to start (ignores rate limits — that's the
      interruption governor's job, not the machine's). */
  function isAvailable() {
    return isAny(S.IDLE, S.SLEEPING);
  }

  function onChange(fn) { watchers.add(fn); return () => watchers.delete(fn); }

  return { S, define, to, can, is, isAny, isEngaged, isAvailable, onChange,
           get current() { return current; },
           get context() { return context; },
           get history() { return history.slice(); } };
})();
