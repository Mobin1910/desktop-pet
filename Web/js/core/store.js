/* Renderer-side mirror of the persisted state.
   Swift owns the file; we own the shape. Writes are debounced so a burst of
   task edits becomes one disk write. */
window.P = window.P || {};

P.store = (function () {
  let state = null;
  let assetScheme = 'petasset';
  const subs = new Set();

  function init(bootstrap) {
    state = bootstrap.state || {};
    assetScheme = bootstrap.assetScheme || 'petasset';
    normalise();
  }

  /** Fill in anything a older/partial state file is missing. */
  function normalise() {
    state.schemaVersion = state.schemaVersion || 1;
    state.character = state.character || {};
    state.character.animation = Object.assign(
      { enabled: true, intensity: 'low', idle: 'breathing', attention: 'bounce', celebration: 'jump', flip: false },
      state.character.animation || {});
    state.character.position = state.character.position || { mode: 'bottom-right' };
    if (state.character.size == null) state.character.size = 140;

    state.preferences = Object.assign({
      dayEndTime: '22:30',
      morningCheckinEnabled: true,
      checkInFrequencyMinutes: 180,
      activeHoursStart: '09:00',
      activeHoursEnd: '21:00',
      quietHoursEnabled: true,
      maxInterruptionsPerHour: 3,
      minMinutesBetweenInterruptions: 20,
      snoozeMinutes: 15,
      carryForwardEnabled: true,
      fridayMode: true,
      salaryDay: 0,
      nativeNotifications: false,
      alwaysOnTop: true,
      showShadow: true,
      gravity: true,
      wander: true,
      reduceWhenIdle: false,
      autoHideMinutes: 2,
      tone: 'warm',
      messageSeconds: 45,
      userName: ''
    }, state.preferences || {});

    if (!Array.isArray(state.wellbeing)) state.wellbeing = [];
    if (!Array.isArray(state.recentPets)) state.recentPets = [];
    // Make sure the active character is present and first, including for state
    // files written before the history existed.
    if (P.pets) P.pets.reconcile(state);
    if (!Array.isArray(state.tasks)) state.tasks = [];
    if (!Array.isArray(state.sessions)) state.sessions = [];
    state.runtime = state.runtime || {};
    state.runtime.reminders = state.runtime.reminders || {};
    state.runtime.interruptions = Array.isArray(state.runtime.interruptions) ? state.runtime.interruptions : [];
  }

  /* Clearing a value: assign null, never `delete`. Writes are merged into the
     canonical state by the shell, and a merge only overwrites keys present in
     the patch — a deleted key simply looks like "no change" and survives.

     The pet window owns tasks, sessions and runtime. It deliberately does NOT
     write character, preferences, wellbeing or `onboarded` — those belong to the
     settings window. Sending only our own slice means a stale snapshot from
     here can never wipe a character the user just chose. */
  function ownedSlice() {
    return {
      tasks: state.tasks,
      sessions: state.sessions,
      runtime: state.runtime
    };
  }

  const flush = P.util.debounce(async () => {
    try { await Bridge.call('state.patch', { patch: ownedSlice() }); }
    catch (e) { console.error('[store] save failed', e); }
  }, 260);

  function save() { flush(); notify(); }

  /** Immediate write — used before anything that might end the process. */
  async function saveNow() {
    try { await Bridge.call('state.patch', { patch: ownedSlice() }); } catch (e) { console.error(e); }
    notify();
  }

  function notify() { for (const fn of Array.from(subs)) { try { fn(state); } catch (e) { console.error(e); } } }
  function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

  /** Adopt state written by the settings window. */
  function adopt(next) {
    if (!next) return;
    state = next;
    normalise();
    notify();
  }

  const get = () => state;
  const prefs = () => state.preferences;
  const character = () => state.character;
  const anim = () => state.character.animation;
  const runtime = () => state.runtime;

  function characterURL() {
    const id = state.character && state.character.id;
    if (!id) return null;
    return `${assetScheme}://character/${id}.png?v=${state.character.version || 1}`;
  }

  return { init, get, prefs, character, anim, runtime, save, saveNow, subscribe, adopt, characterURL, normalise };
})();
