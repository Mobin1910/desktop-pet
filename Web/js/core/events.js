/* Event bus.
   The animation system listens to these names and knows nothing about tasks or
   reminders; the domain layer emits them and knows nothing about animation. */
window.P = window.P || {};

P.events = (function () {
  const listeners = new Map();

  const NAMES = {
    APP_START:       'APP_START',
    TASK_ADDED:      'TASK_ADDED',
    TASK_COMPLETED:  'TASK_COMPLETED',
    TASK_MOVED:      'TASK_MOVED',
    TASK_DROPPED:    'TASK_DROPPED',
    REMINDER_DUE:    'REMINDER_DUE',
    REMINDER_DONE:   'REMINDER_DONE',
    MORNING_CHECKIN: 'MORNING_CHECKIN',
    CHECKIN:         'CHECKIN',
    END_OF_DAY:      'END_OF_DAY',
    FRIDAY:          'FRIDAY',
    PAYDAY:          'PAYDAY',
    USER_IDLE:       'USER_IDLE',
    USER_SNOOZED:    'USER_SNOOZED',
    USER_RETURNED:   'USER_RETURNED',
    ALL_DONE:        'ALL_DONE'
  };

  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  }

  function emit(name, payload) {
    const direct = listeners.get(name);
    if (direct) for (const fn of Array.from(direct)) safe(fn, [payload, name]);
    const all = listeners.get('*');
    if (all) for (const fn of Array.from(all)) safe(fn, [name, payload]);
  }

  function safe(fn, args) {
    try { fn.apply(null, args); }
    catch (e) { console.error('[events]', e); }
  }

  return { on, emit, NAMES };
})();
