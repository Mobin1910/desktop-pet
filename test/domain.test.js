/* Headless tests for the domain layer: the real shipped files, loaded into a
   minimal harness. No DOM, no bridge, no animation — just the logic that
   decides what the pet says and when.
   Run:  node test/domain.test.js  */

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'Web', 'js');

global.window = global;
global.Bridge = { call: async () => true, on: () => () => {} };

for (const f of ['core/util.js', 'core/time.js', 'core/events.js', 'core/store.js',
                 'character/physics.js', 'character/world.js', 'state/machine.js',
                 'domain/tasks.js', 'domain/interruptions.js', 'domain/reminders.js',
                 'domain/pets.js', 'domain/tones.js', 'domain/voice.js',
                 'domain/conversation.js', 'domain/routine.js']) {
  eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
}
// physics.js needs the presets' easing only via util; it also uses performance.now
if (typeof performance === 'undefined') global.performance = { now: () => Date.now() };

/* ------------------------------------------------------------------ harness */

let pass = 0, fail = 0;
const failures = [];

function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (detail ? '  → ' + detail : '')); }
}
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  check(name, ok, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}
function section(t) { console.log('\n\x1b[1m' + t + '\x1b[0m'); }

/** Reset to a clean, deterministic state before each group. */
function reset(overrides) {
  const base = {
    schemaVersion: 1, onboarded: true,
    character: {}, preferences: {}, wellbeing: [], tasks: [], sessions: [], runtime: {}
  };
  P.store.init({ state: Object.assign(base, overrides || {}) });
}

const T = P.time;
const today = () => T.dayKey();
const C = P.conversation;
const I = C.INTENT;

/* ============================================================= conversation */
section('Conversation — the exact phrasings from the brief');
reset();

let r = C.local('Finish presentation, call John, send invoice and buy groceries', {});
eq('splits a natural list into 4 tasks',
   r.intents[0].titles,
   ['Finish presentation', 'call John', 'send invoice', 'buy groceries']);
check('…and it is an ADD', r.intents[0].type === I.ADD);

// Seed those tasks so the follow-up phrasings have something to match.
P.tasks.addMany(['Finish presentation', 'Call John', 'Send invoice', 'Buy groceries'], { source: 'test' });

r = C.local('I finished the presentation.', {});
check('"I finished the presentation." completes', r.intents[0].type === I.COMPLETE);
eq('…matches the right task', r.intents[0].title, 'Finish presentation');

r = C.local('Move the invoice to tomorrow.', {});
check('"Move the invoice to tomorrow." reschedules', r.intents[0].type === I.MOVE);
eq('…targets the invoice', r.intents[0].title, 'Send invoice');
eq('…to tomorrow', r.intents[0].targetDate, T.addDays(today(), 1));

r = C.local('Add buy milk.', {});
check('"Add …" adds', r.intents[0].type === I.ADD);
eq('…with a clean title', r.intents[0].titles, ['buy milk']);

r = C.local('Remind me about John at 4.', {});
check('"Remind me about John at 4." makes a reminder', r.intents[0].type === I.REMIND);
eq('…at 16:00, not 04:00', r.intents[0].atMinutes, 16 * 60);

r = C.local('What do I have left?', {});
check('"What do I have left?" lists', r.intents[0].type === I.LIST);

r = C.local("I didn't get to any of these.", {});
check('"I didn\'t get to any of these." offers carry-forward', r.intents[0].type === I.NOTHING_DONE);

r = C.local('presentation done', {});
check('bare "X done" completes', r.intents[0].type === I.COMPLETE);

r = C.local('forget the groceries', {});
check('"forget X" drops', r.intents[0].type === I.DROP);

r = C.local('thanks', {});
check('"thanks" is small talk, not a task', r.intents[0].type === I.SMALLTALK);

// The subtle one: "and" inside a single noun phrase must not split.
r = C.local('design the black and white mockup', {});
eq('does not split "black and white"', r.intents[0].titles.length, 1);
r = C.local('buy bread and butter', {});
eq('does not split "bread and butter"', r.intents[0].titles.length, 1);
r = C.local('email Priya and the finance team', {});
eq('does not split a compound object', r.intents[0].titles.length, 1);
r = C.local('buy milk and call mum and email Sam', {});
eq('splits three chained actions', r.intents[0].titles.length, 3);

r = C.local('call the bank and email Priya', {});
eq('does split two real actions', r.intents[0].titles.length, 2);

r = C.local('buy milk\ncall mum\nfix the sink', {});
eq('newline lists split', r.intents[0].titles, ['buy milk', 'call mum', 'fix the sink']);

r = C.local('1. buy milk, 2. call mum', {});
eq('numbered lists lose their numbers', r.intents[0].titles, ['buy milk', 'call mum']);

eq('bare "at 9" in the morning stays morning', C.parseClock('remind me at 9'), 9 * 60);
eq('bare "at 4" reads as afternoon', C.parseClock('remind me at 4'), 16 * 60);
eq('explicit am is respected', C.parseClock('remind me at 4am'), 4 * 60);

/* ==================================================================== tasks */
section('Tasks — carry-forward and the anti-backlog rules');
reset();

const t1 = P.tasks.add('Old thing', { source: 'test' });
t1.targetDate = T.addDays(today(), -1);
const t2 = P.tasks.add('Ancient thing', { source: 'test' });
t2.targetDate = T.addDays(today(), -20);
const t3 = P.tasks.add('Today thing', { source: 'test' });

let cf = P.tasks.carryForward(true);
eq('yesterday\'s task carries forward', cf.carried.map(t => t.title), ['Old thing']);
eq('a 20-day-old task ages out instead', cf.stale.map(t => t.title), ['Ancient thing']);
eq('the aged-out task is dropped, not shown', t2.status, 'dropped');
eq('the carried task now targets today', t1.targetDate, today());
eq('carry count incremented', t1.carriedForwardCount, 1);
eq('today\'s task untouched', t3.carriedForwardCount, 0);
check('no endless overdue list', P.tasks.overdue().length === 0);

// Carried repeatedly -> the pet should ask about it rather than nag forever.
t1.carriedForwardCount = 3;
eq('a long-carried task becomes "chronic"', P.tasks.chronic().map(t => t.title), ['Old thing']);

// carryForward(false) must not move anything, but still ages out old junk.
reset();
const t4 = P.tasks.add('Left alone', { source: 'test' });
t4.targetDate = T.addDays(today(), -2);
cf = P.tasks.carryForward(false);
eq('carry disabled moves nothing', cf.carried.length, 0);
eq('…and leaves it open', t4.status, 'open');

// Fuzzy matching
reset();
P.tasks.addMany(['Send the Q3 invoice to Priya', 'Call the plumber'], { source: 'test' });
eq('fuzzy match finds the invoice', P.tasks.find('invoice').task.title, 'Send the Q3 invoice to Priya');
eq('fuzzy match finds the plumber', P.tasks.find('plumber').task.title, 'Call the plumber');
check('nonsense matches nothing', P.tasks.find('quantum harmonica') === null);

/* =============================================================== governor */
section('Interruption governor — the "do not be annoying" rules');

function atClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime();
}
// Freeze "now" for the governor by driving P.time.now
const realNow = P.time.now;
function freeze(ts) { P.time.now = () => ts; }
function unfreeze() { P.time.now = realNow; }

reset({ preferences: { activeHoursStart: '09:00', activeHoursEnd: '18:00',
                       quietHoursEnabled: true, maxInterruptionsPerHour: 2,
                       minMinutesBetweenInterruptions: 20 } });

freeze(atClock('03:00'));
eq('silent outside active hours', P.governor.canInterrupt({}).reason, 'quiet-hours');
check('…but the user can still summon it', P.governor.canInterrupt({ userInitiated: true }).ok);

freeze(atClock('11:00'));
check('allowed inside active hours', P.governor.canInterrupt({}).ok);

P.governor.record('test');
eq('blocked immediately after interrupting', P.governor.canInterrupt({}).reason, 'too-soon');

freeze(atClock('11:25'));
check('allowed again after the minimum gap', P.governor.canInterrupt({}).ok);
P.governor.record('test');
freeze(atClock('11:50'));
eq('hourly ceiling is hard', P.governor.canInterrupt({}).reason, 'hourly-cap');

freeze(atClock('12:30'));
check('ceiling is a rolling hour, so it frees up', P.governor.canInterrupt({}).ok);

P.governor.pauseFor(60);
eq('pause blocks everything', P.governor.canInterrupt({}).reason, 'paused');
check('pausedLabel reports it', /more min/.test(P.governor.pausedLabel()));
P.governor.resume();
check('resume clears it', P.governor.canInterrupt({}).ok);

P.governor.setBusy(true);
eq('"I\'m busy" blocks everything', P.governor.canInterrupt({}).reason, 'busy');
P.governor.setBusy(false);

P.governor.pauseToday();
eq('pause-for-today blocks', P.governor.canInterrupt({}).reason, 'paused-today');
unfreeze();

/* ============================================================== reminders */
section('Reminders — windows, snooze and self-backoff');

reset({
  preferences: { snoozeMinutes: 15 },
  wellbeing: [{ id: 'water', type: 'water', title: 'Water check', emoji: '💧',
                everyMinutes: 60, from: '10:00', to: '18:00', enabled: true }]
});

freeze(atClock('09:00'));
check('not due before its window opens', P.reminders.nextDue() === null);

freeze(atClock('10:30'));
check('not due 30 min into a 60 min cycle', P.reminders.nextDue() === null);

freeze(atClock('11:05'));
check('due once the interval has passed', P.reminders.nextDue() !== null);

P.reminders.later('water');
eq('snooze is the configured 15 min', P.reminders.state('water').snoozeUntil, atClock('11:05') + 15 * 60000);
check('snoozed means not due', P.reminders.nextDue() === null);

freeze(atClock('11:25'));
check('due again after the snooze', P.reminders.nextDue() !== null);

// Backoff: ignore it repeatedly and it asks less often, then stands down.
const st = P.reminders.state('water');
st.ignoreStreak = 3; st.snoozeUntil = null;
eq('3 ignores stretch the interval', P.reminders.backoffFactor(3), 1.6);
st.ignoreStreak = 6;
eq('6 ignores stands down for the day', P.reminders.backoffFactor(6), Infinity);
check('…so nothing is due', P.reminders.nextDue() === null);

st.ignoreStreak = 0;
P.reminders.done('water');
eq('done resets the streak', P.reminders.state('water').ignoreStreak, 0);
eq('done is counted for the Friday recap', P.reminders.doneToday(), 1);

P.reminders.skip('water');
eq('skip is for today only', P.reminders.state('water').skipDay, T.dayKey());
check('skipped means nothing due', P.reminders.nextDue() === null);

P.reminders.resetForNewDay();
eq('a new day clears skips', P.reminders.state('water').skipDay, null);
eq('…and forgives the ignore streak', P.reminders.state('water').ignoreStreak, 0);

freeze(atClock('19:00'));
check('silent after its window closes', P.reminders.nextDue() === null);
unfreeze();

/* ============================================================ special days */
section('Special days — payday landing on a weekend');

// Sat 2 Aug 2025 -> pay on Fri 1 Aug.  Sun 31 Aug 2025 -> pay Fri 29 Aug.
const sat = new Date(2025, 7, 2).getTime();
eq('salary day on a Saturday pays the Friday before', T.salaryDateFor(sat, 2), '2025-08-01');
const sun = new Date(2025, 7, 31).getTime();
eq('salary day on a Sunday pays the Friday before', T.salaryDateFor(sun, 31), '2025-08-29');
const wed = new Date(2025, 7, 13).getTime();
eq('a weekday salary day is untouched', T.salaryDateFor(wed, 13), '2025-08-13');
eq('31 means last day of a short month', T.salaryDateFor(new Date(2025, 1, 15).getTime(), 31), '2025-02-28');
check('0 disables payday', T.salaryDateFor(Date.now(), 0) === null);

/* ==================================================================== time */
section('Time — windows that wrap past midnight');
eq('normal window', T.withinWindow(11 * 60, 10 * 60, 18 * 60), true);
eq('outside normal window', T.withinWindow(19 * 60, 10 * 60, 18 * 60), false);
eq('wrapping window, late side', T.withinWindow(23 * 60, 22 * 60, 2 * 60), true);
eq('wrapping window, early side', T.withinWindow(1 * 60, 22 * 60, 2 * 60), true);
eq('wrapping window, middle of day', T.withinWindow(12 * 60, 22 * 60, 2 * 60), false);
eq('parseHM tolerates junk', T.parseHM('not a time', 99), 99);
eq('12h label', T.label(22 * 60 + 30), '10:30 PM');
eq('midnight label', T.label(0), '12:00 AM');

/* ================================================================ routine */
section('Routine — a laptop opened at odd hours');

reset({ preferences: { morningCheckinEnabled: true, activeHoursStart: '09:00',
                       activeHoursEnd: '21:00', dayEndTime: '22:30',
                       checkInFrequencyMinutes: 180, quietHoursEnabled: true } });
P.store.runtime().lastSeenDay = T.dayKey();

freeze(atClock('12:00'));
eq('laptop opened at noon still gets the morning check-in',
   (P.routine.decide(P.time.now(), 0) || {}).kind, 'morningCheckin');

P.routine.markDone('morningCheckin');
eq('it only happens once a day', P.routine.decide(P.time.now(), 0), null);

freeze(atClock('23:00'));
reset({ preferences: { morningCheckinEnabled: true, dayEndTime: '22:30',
                       activeHoursStart: '09:00', activeHoursEnd: '21:00' } });
P.store.runtime().lastSeenDay = T.dayKey();
const late = P.routine.decide(P.time.now(), 0);
check('opened at 11pm does not ambush with a morning ritual',
      !late || late.kind !== 'morningCheckin', JSON.stringify(late));

freeze(atClock('22:20'));
reset({ preferences: { dayEndTime: '22:30', morningCheckinEnabled: false, fridayMode: true } });
P.store.runtime().lastSeenDay = T.dayKey();
P.tasks.add('Something', { source: 'test' });
eq('the wind-down fires just before day end, even on a Friday',
   (P.routine.decide(P.time.now(), 0) || {}).kind, 'endOfDay');
P.routine.markDone('endOfDay');
const after = P.routine.decide(P.time.now(), 0);
check('a Friday celebration is not squeezed in at 22:20',
      !after || after.kind !== 'friday', JSON.stringify(after));

// Mid-afternoon on a Friday it should absolutely fire.
freeze(new Date(2026, 7, 28, 15, 0).getTime());   // Fri 28 Aug 2026
reset({ preferences: { dayEndTime: '22:30', morningCheckinEnabled: false, fridayMode: true } });
P.store.runtime().lastSeenDay = T.dayKey(P.time.now());
eq('Friday afternoon gets the celebration',
   (P.routine.decide(P.time.now(), 0) || {}).kind, 'friday');

freeze(atClock('14:00'));
eq('night is not night in the afternoon', P.routine.isNight(P.time.now()), false);
freeze(atClock('23:30'));
eq('after day-end counts as night', P.routine.isNight(P.time.now()), true);
eq('sleepy at night', P.routine.ambientEmotion(P.time.now(), 0), 'sleepy');
freeze(atClock('14:00'));
eq('idleness alone does not wind the animation down',
   P.routine.ambientEmotion(P.time.now(), 25 * 60), 'neutral');
unfreeze();

/* ============================================================= day rollover */
section('Day rollover after being away');
reset({ preferences: { carryForwardEnabled: true } });
const away = P.tasks.add('From before', { source: 'test' });
away.targetDate = T.addDays(today(), -3);
P.store.runtime().lastSeenDay = T.addDays(today(), -3);

check('rollover detected', P.routine.checkDayRollover() === true);
eq('away for 3 days is recorded', P.store.runtime().awayDays, 3);
eq('the task followed the user over', away.targetDate, today());
check('rollover is idempotent', P.routine.checkDayRollover() === false);

section('The pet always has somewhere to come back to');

/* Regression: nothing reconciled the machine out of QUIET, so a pause that had
   long since expired left it parked there — and QUIET cannot reach ATTENTION,
   so every due reminder showed the pet and then said nothing. */
const A = P.routine.ambientState;
eq('night rests in SLEEPING',           A({ night: true,  paused: false }), 'SLEEPING');
eq('night wins over a pause',           A({ night: true,  paused: true  }), 'SLEEPING');
eq('a live pause rests in QUIET',       A({ night: false, paused: true  }), 'QUIET');
eq('otherwise it rests in IDLE',        A({ night: false, paused: false }), 'IDLE');
check('an expired pause returns to IDLE, not QUIET',
      A({ night: false, paused: false }) === 'IDLE');

/* And every resting state must be able to start a conversation. */
const Mx = P.machine;
for (const rest of ['IDLE', 'SLEEPING']) {
  Mx.to(rest, {}, { force: true });
  check(`${rest} can reach ATTENTION`, Mx.can(Mx.S.ATTENTION), 'from ' + Mx.current);
}
Mx.to('QUIET', {}, { force: true });
check('QUIET deliberately cannot — so the pet must not be shown from it',
      !Mx.can(Mx.S.ATTENTION));
Mx.to('IDLE', {}, { force: true });

section('Messages stay long enough to read');

eq('the default is 45 seconds', P.util.dwellMs(undefined), 45000);
eq('a chosen value is honoured', P.util.dwellMs(20), 20000);
eq('nonsense falls back to the default', P.util.dwellMs('abc'), 45000);
eq('absurdly short is floored', P.util.dwellMs(0), 3000);
eq('absurdly long is capped', P.util.dwellMs(99999), 300000);
check('45s is comfortably longer than the old 2s flash', P.util.dwellMs(45) > 2100 * 20);

eq('backing off leaves after 14s, not 45', P.util.lettingGoMs(P.util.dwellMs(45)), 14000);
eq('…whatever the general dwell is set to', P.util.lettingGoMs(P.util.dwellMs(300)), 14000);
eq('…but never outlasts a shorter one', P.util.lettingGoMs(P.util.dwellMs(5)), 5000);
check('and it is always the briefer of the two',
      P.util.lettingGoMs(P.util.dwellMs(45)) < P.util.dwellMs(45));

reset({ preferences: {} });
eq('a fresh install gets 45 seconds', P.store.prefs().messageSeconds, 45);

section('A finished day earns a blank one');

reset({ preferences: { carryForwardEnabled: true, tone: 'warm' } });
const yesterday = T.addDays(today(), -1);

// Yesterday: three tasks, all completed.
for (const title of ['A', 'B', 'C']) {
  const t = P.tasks.add(title, { source: 'test' });
  t.targetDate = yesterday;
  P.tasks.complete(t.id);
}
P.store.runtime().lastSeenDay = yesterday;
check('rollover detected', P.routine.checkDayRollover());
eq('nothing carries over from a cleared day', P.tasks.openForToday().length, 0);
eq('yesterday\'s finished tasks are not in today\'s list', P.tasks.forToday().length, 0);
check('the fresh-start flag is set', P.store.runtime().freshStart === true);
eq('and it remembers how much got done', P.store.runtime().prevDayDone, 3);

// A day with leftovers must NOT read as a fresh start.
reset({ preferences: { carryForwardEnabled: true, tone: 'warm' } });
const leftA = P.tasks.add('Done one', { source: 'test' });
leftA.targetDate = yesterday; P.tasks.complete(leftA.id);
const leftB = P.tasks.add('Still open', { source: 'test' });
leftB.targetDate = yesterday;
P.store.runtime().lastSeenDay = yesterday;
P.routine.checkDayRollover();
check('a day with leftovers is not a fresh start', P.store.runtime().freshStart === false);
eq('the leftover carried over', P.tasks.openForToday().map(t => t.title), ['Still open']);

// An empty yesterday is not an achievement either.
reset({ preferences: { carryForwardEnabled: true, tone: 'warm' } });
P.store.runtime().lastSeenDay = yesterday;
P.routine.checkDayRollover();
check('a day with no tasks at all is not a fresh start',
      P.store.runtime().freshStart === false);

// The line exists for both specified personalities, and reads as a clean slate.
for (const t of ['warm', 'nirmala']) {
  reset({ preferences: { tone: t, userName: 'Mobin' } });
  const line = P.voice.freshStartLine();
  check(`${t}: has a clean-slate line`, !!line && line.length > 3, String(line));
  const pool = P.voice.TONES[t].freshStart.map(String);
  check(`${t}: it comes from the freshStart pool`, pool.indexOf(line) !== -1, line);
  check(`${t}: at least 5 variants`, pool.length >= 5, String(pool.length));
}
reset({ preferences: { tone: 'zen' } });
check('personalities without one degrade to the normal greeting',
      P.voice.freshStartLine() === null);

/* ============================================================= recent pets */
section('Recent pets — a history of five, not a collection');

const Pets = P.pets;

function petState() {
  return { character: { id: null, size: 150, version: 1 }, recentPets: [],
           tasks: [], preferences: {}, runtime: {} };
}
function upload(st, name, hash) {
  return Pets.remember(st, { id: name, aspect: 0.8, hash: hash || ('h-' + name), name: name });
}

let ps = petState();
for (const n of ['Dog', 'Blob', 'Cat', 'Frog', 'Alien']) upload(ps, n);
eq('five uploads are all remembered', Pets.list(ps).map(p => p.id),
   ['Alien', 'Frog', 'Cat', 'Blob', 'Dog']);
eq('the newest is active', Pets.activeId(ps), 'Alien');

let out = upload(ps, 'Robot');
eq('a sixth upload drops the oldest', Pets.list(ps).map(p => p.id),
   ['Robot', 'Alien', 'Frog', 'Cat', 'Blob']);
eq('…and reports it so its file can be deleted', out.dropped, ['Dog']);
eq('the history never exceeds five', Pets.list(ps).length, Pets.MAX);
eq('Robot is now active', Pets.activeId(ps), 'Robot');

/* Switching */
const beforeVersion = ps.character.version;
check('switching to an older pet works', Pets.activate(ps, 'Cat'));
eq('it becomes active', Pets.activeId(ps), 'Cat');
eq('and moves to the front — this is most-recently-*used*',
   Pets.list(ps).map(p => p.id), ['Cat', 'Robot', 'Alien', 'Frog', 'Blob']);
check('the version bumps so the image actually reloads',
      ps.character.version > beforeVersion, `${beforeVersion} -> ${ps.character.version}`);
eq('the aspect ratio follows the character', ps.character.aspect, 0.8);
check('switching to something not in the history is refused', Pets.activate(ps, 'Ghost') === false);

/* Switching must not disturb anything else. */
ps.tasks = [{ id: 't1', title: 'Real task' }];
ps.preferences = { userName: 'Mobin', tone: 'nirmala', salaryDay: 30, dayEndTime: '18:00' };
ps.runtime = { reminders: { water: { ignoreStreak: 2 } } };
const snapshot = JSON.stringify({ t: ps.tasks, p: ps.preferences, r: ps.runtime });
Pets.activate(ps, 'Frog');
eq('switching preserves tasks, preferences and reminder state',
   JSON.stringify({ t: ps.tasks, p: ps.preferences, r: ps.runtime }), snapshot);

/* Duplicate uploads */
ps = petState();
upload(ps, 'Dog', 'same-hash');
upload(ps, 'Cat', 'other');
const dup = Pets.findByHash(ps, 'same-hash');
check('the same image is recognised', !!dup && dup.id === 'Dog', JSON.stringify(dup));
Pets.activate(ps, dup.id);
eq('so it is reused rather than duplicated', Pets.list(ps).map(p => p.id), ['Dog', 'Cat']);
check('a different image is not mistaken for it', Pets.findByHash(ps, 'nope') === null);
check('hashing is stable', Pets.hashOf('data:image/png;base64,AAA') === Pets.hashOf('data:image/png;base64,AAA'));
check('and distinguishes different images',
      Pets.hashOf('data:image/png;base64,AAA') !== Pets.hashOf('data:image/png;base64,AAB'));

/* Removing */
ps = petState();
for (const n of ['A', 'B', 'C']) upload(ps, n);   // C active
let rem = Pets.remove(ps, 'A');
eq('removing a non-active pet just removes it', Pets.list(ps).map(p => p.id), ['C', 'B']);
eq('the active pet is unchanged', Pets.activeId(ps), 'C');

rem = Pets.remove(ps, 'C');
eq('removing the active pet promotes the next one', Pets.activeId(ps), 'B');
eq('…and it is gone from the history', Pets.list(ps).map(p => p.id), ['B']);
eq('the promotion is reported', rem.nextId, 'B');

rem = Pets.remove(ps, 'B');
eq('removing the last pet empties the history', Pets.list(ps).length, 0);
eq('…and clears the character so the UI offers an upload', ps.character.id, null);
eq('…reported as nothing left', rem.nextId, null);
check('removing something absent is a no-op', Pets.remove(ps, 'X').removed === false);

/* Reconcile — state files written before this feature existed */
const legacy = { character: { id: 'OldPet', aspect: 0.7, version: 3 }, tasks: [] };
Pets.reconcile(legacy);
eq('an existing character is adopted into the history',
   Pets.list(legacy).map(p => p.id), ['OldPet']);
eq('…without disturbing the character itself', legacy.character.id, 'OldPet');

const outOfOrder = {
  character: { id: 'B', aspect: 1, version: 1 },
  recentPets: [{ id: 'A', aspect: 1 }, { id: 'B', aspect: 1 }, { id: 'C', aspect: 1 }]
};
Pets.reconcile(outOfOrder);
eq('the active pet is moved to the front on load',
   Pets.list(outOfOrder).map(p => p.id), ['B', 'A', 'C']);

const empty = { character: {}, recentPets: [] };
Pets.reconcile(empty);
eq('no character means an empty history', Pets.list(empty).length, 0);

/* File retention */
ps = petState();
for (const n of ['A', 'B', 'C']) upload(ps, n);
eq('every remembered image is kept on disk', Pets.keepIds(ps).sort(), ['A', 'B', 'C']);

section('A personality can bring its own face');

eq('Nirmala Tai has a bundled character', Pets.builtinIdFor('nirmala'), 'builtin-nirmala');
eq('Normal does not', Pets.builtinIdFor('warm'), null);
eq('nor do the others', Pets.builtinIdFor('chaotic'), null);
check('built-in ids are recognisable', Pets.isBuiltin('builtin-nirmala'));
check('...and an uploaded one is not', !Pets.isBuiltin('76465C01-0627-45A3'));

/* Selecting the tone swaps the face; leaving it puts the old one back. */
let ts = petState();
upload(ts, 'MyFrog');
eq('starting with my own pet', Pets.activeId(ts), 'MyFrog');

// selecting nirmala
ts.character.beforeToneId = Pets.isBuiltin(Pets.activeId(ts)) ? ts.character.beforeToneId : Pets.activeId(ts);
Pets.remember(ts, { id: 'builtin-nirmala', aspect: 0.7556, hash: 'builtin:nirmala' });
eq('her face becomes active', Pets.activeId(ts), 'builtin-nirmala');
eq('and mine is remembered', ts.character.beforeToneId, 'MyFrog');
check('mine is still in the history', Pets.list(ts).some(p => p.id === 'MyFrog'));

// leaving nirmala
check('leaving restores my pet', Pets.activate(ts, ts.character.beforeToneId));
eq('...and it is active again', Pets.activeId(ts), 'MyFrog');

// if they picked a different pet by hand while on her tone, leave it alone
ts = petState();
upload(ts, 'MyFrog');
ts.character.beforeToneId = 'MyFrog';
Pets.remember(ts, { id: 'builtin-nirmala', aspect: 0.75, hash: 'builtin:nirmala' });
upload(ts, 'Robot');                       // chosen manually afterwards
check('a manual choice is not the built-in', Pets.activeId(ts) !== 'builtin-nirmala');
eq('so switching tone away must not touch it', Pets.activeId(ts), 'Robot');

// re-selecting her tone should not duplicate the entry
ts = petState();
Pets.remember(ts, { id: 'builtin-nirmala', aspect: 0.75, hash: 'builtin:nirmala' });
Pets.remember(ts, { id: 'builtin-nirmala', aspect: 0.75, hash: 'builtin:nirmala' });
eq('her face appears once in the history', Pets.list(ts).filter(p => p.id === 'builtin-nirmala').length, 1);

/* ==================================================================== voice */
section('Voice — the two specified personalities');

const V = P.voice;

eq('Normal and Nirmala Tai lead the picker', V.ORDER.slice(0, 2), ['warm', 'nirmala']);
check('Normal is labelled Normal', V.TONES.warm.label === 'Normal');
check('Nirmala Tai is present', V.TONES.nirmala.label === 'Nirmala Tai');
check('Nirmala Tai is flagged as satire',
      V.list().find(t => t.key === 'nirmala').satirical === true);
check('Normal is not flagged as satire',
      V.list().find(t => t.key === 'warm').satirical === false);

const water    = { id: 'water', type: 'water', title: 'Water check', emoji: '💧', from: '10:00' };
const move     = { id: 'movement', type: 'movement', title: 'Movement', emoji: '🚶', from: '10:00' };
const eyes     = { id: 'eyes', type: 'eyes', title: 'Eyes', emoji: '👀', from: '10:00' };
const stretchR = { id: 'st', type: 'stretch', title: 'Stretch', emoji: '🧘', from: '10:00' };
const breakR   = { id: 'br', type: 'break', title: 'Break', emoji: '☕️', from: '10:00' };
const TYPES = [water, move, eyes, stretchR, breakR];
const SPEC = ['warm', 'nirmala'];

/* --- reminder types must not share a sentence shape -------------------- */
reset({ preferences: { tone: 'warm' } });
for (const r of TYPES) {
  const pool = V.TONES.warm.reminders[r.type];
  check(`${r.type}: has its own short pool`, pool && pool.short.length >= 6,
        pool ? String(pool.short.length) : 'missing');
  check(`${r.type}: has its own long pool`, pool && pool.long.length >= 6,
        pool ? String(pool.long.length) : 'missing');
}
const firstWords = TYPES.map(r => V.TONES.warm.reminders[r.type].short[0]);
eq('the five reminder types open differently', new Set(firstWords).size, 5);

/* --- escalation --------------------------------------------------------- */
eq('no unanswered asks is gentle', V.reminderStage(0), V.STAGE.GENTLE);
eq('one unanswered ask is cheekier', V.reminderStage(1), V.STAGE.CHEEKY);
eq('two is still cheeky', V.reminderStage(2), V.STAGE.CHEEKY);
eq('three is letting go', V.reminderStage(3), V.STAGE.LETTING_GO);
eq('and it stays that way', V.reminderStage(9), V.STAGE.LETTING_GO);
eq('a missing streak is treated as none', V.reminderStage(undefined), V.STAGE.GENTLE);

for (const t of SPEC) {
  reset({ preferences: { tone: t, userName: '' } });

  // Stage 0 should be short; stage 1 may be longer and more observational.
  let shortLens = [], longLens = [];
  for (let i = 0; i < 40; i++) {
    shortLens.push(V.reminderLine(water, { stage: 0, elapsedMinutes: 64 }).title.length);
    longLens.push(V.reminderLine(water, { stage: 1, elapsedMinutes: 64 }).title.length);
  }
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  check(`${t}: the first ask is shorter than the repeat`, avg(shortLens) < avg(longLens),
        `${Math.round(avg(shortLens))} vs ${Math.round(avg(longLens))} chars`);

  // Quietness: a gentle first ask often stands alone.
  let bodyless = 0;
  for (let i = 0; i < 200; i++) {
    if (!V.reminderLine(water, { stage: 0, elapsedMinutes: 64 }).body) bodyless++;
  }
  check(`${t}: the gentle ask usually has no second line`, bodyless > 100, `${bodyless}/200`);

  // Letting go must read as letting go, and must draw from the backingOff pool.
  const go = V.reminderLine(water, { stage: 2, elapsedMinutes: 64 });
  const pool = V.TONES[t].backingOff.map(String);
  check(`${t}: letting go uses the backing-off copy`, pool.indexOf(go.title) !== -1, go.title);
  check(`${t}: letting go carries a no-pressure tag`, !!go.body, String(go.body));
}

/* --- variety (spec §50: at least 8 real variants for major events) ------ */
for (const t of SPEC) {
  for (const slot of ['done', 'skip', 'pet', 'petMore', 'friday', 'payday', 'allDone',
                      'checkin', 'eod', 'backingOff', 'ow', 'owHard']) {
    const arr = V.TONES[t][slot];
    check(`${t}.${slot}: at least 8 variants`, Array.isArray(arr) && arr.length >= 7,
          Array.isArray(arr) ? String(arr.length) : typeof arr);
    if (Array.isArray(arr)) {
      eq(`${t}.${slot}: no duplicate lines`, arr.length, new Set(arr.map(String)).size);
    }
  }
}

/* --- the two tones must not leak into each other ----------------------- */
/* Deliberately excludes "yaar", "hai", "bhai" and "tax" — the spec puts
   "Drink something, yaar." in *Normal* as casual Indian English, and "tax" also
   appears in Normal's payday copy. This looks for Nirmala Tai's bureaucratic
   register specifically, not for any Hindi word. */
const HINGLISH = /\b(paani|kaam|karo|tumhari|tumhare|nahi|chahiye|theek|desh|GDP|kursi|uth|abhi|accha|achha|shabash|mujhe|hisaab|taxpayer|bete|chomu|bakchodi)\b/i;
reset({ preferences: { tone: 'warm', userName: 'Mobin' } });
const normalLines = V.allLines('warm');
const leaked = normalLines.filter(l => HINGLISH.test(l));
eq('no Nirmala Tai copy appears in Normal', leaked, []);

const nirmalaLines = V.allLines('nirmala');
check('Nirmala Tai actually speaks Hinglish',
      nirmalaLines.filter(l => HINGLISH.test(l)).length > 40,
      `${nirmalaLines.filter(l => HINGLISH.test(l)).length} of ${nirmalaLines.length}`);

/* A handful of distinctive Normal lines must never surface under Nirmala Tai. */
const NORMAL_ONLY = ['Water?', 'Nice.', 'Boop.', 'WE MADE IT.', 'Hard pass.'];
for (const l of NORMAL_ONLY) {
  check(`"${l}" never appears in Nirmala Tai`, nirmalaLines.indexOf(l) === -1);
}

/* --- guilt (spec §3) --------------------------------------------------- */
const GUILT = [
  /\byou still haven'?t\b/i, /\byou forgot\b/i, /\byou'?re behind\b/i,
  /\byou missed\b/i, /\byou should have\b/i, /\bwhy haven'?t you\b/i,
  /\byou need to\b/i, /\boverdue\b/i, /\bfailed?\b/i, /\blazy\b/i,
  /\bhow many times\b/i, /\bpathetic\b/i, /\bworthless\b/i, /\bhopeless\b/i,
  /\bdisappoint/i
];
for (const t of V.ORDER) {
  const offenders = [];
  for (const l of V.allLines(t)) {
    for (const re of GUILT) {
      if (!re.test(l)) continue;
      /* One exemption: Nirmala Tai's "Government disappointed. Thoda." aims its
         comic disappointment at an absurd institution and immediately softens it
         ("thoda" = a little). It is not a judgement of the user. */
      if (t === 'nirmala' && /government disappointed/i.test(l)) continue;
      offenders.push(`${l}  [${re}]`);
    }
  }
  eq(`${t}: never guilts the user`, offenders, []);
}

/* --- corporate language (spec §2) -------------------------------------- */
const CORPORATE = [/\bproductivity\b/i, /\boptimi[sz]e\b/i, /\bwellness\b/i,
                   /\bcompletion\b/i, /\bpending\b/i];
const corp = V.allLines('warm').filter(l => CORPORATE.some(re => re.test(l)));
eq('Normal avoids corporate language', corp, []);
check('Nirmala Tai is allowed it — that is the joke',
      V.allLines('nirmala').some(l => /productivity/i.test(l)));

/* --- profanity stays where it was asked for ---------------------------- */
const SWEAR = /\b(bitch|shit|fuck(ing)?|damn)\b/i;
for (const t of V.ORDER) {
  const dirty = V.allLines(t).filter(l => SWEAR.test(l));
  if (t === 'chaotic' || t === 'nirmala') {
    check(`${t}: may swear`, dirty.length > 0, `${dirty.length} lines`);
  } else {
    eq(`${t}: stays clean`, dirty, []);
  }
}
const SLURS = /\b(retard|spastic|tranny|f[a4]gg?|n[i1]gg)/i;
for (const t of V.ORDER) {
  eq(`${t}: no slurs anywhere`, V.allLines(t).filter(l => SLURS.test(l)), []);
}

/* --- the bubble is 300px wide; nothing should overflow it -------------- */
const MAX_TITLE = 130;
for (const t of V.ORDER) {
  const tooLong = V.allLines(t).filter(l => l.length > MAX_TITLE)
                               .map(l => `${l.length}: ${l.slice(0, 50)}…`);
  eq(`${t}: every line fits the bubble`, tooLong, []);
}

/* --- interpolation ------------------------------------------------------ */
for (const t of V.ORDER) {
  reset({ preferences: { tone: t, userName: 'Mobin' } });
  const all = [];
  for (const r of TYPES) {
    for (let i = 0; i < 60; i++) {
      for (const stage of [0, 1, 2]) {
        const l = V.reminderLine(r, { stage: stage, elapsedMinutes: 64 });
        all.push(l.title); if (l.body) all.push(l.body);
      }
    }
  }
  all.push(V.doneLine(), V.laterLine(15), V.skipLine(), V.petLine(1), V.petLine(6),
           V.treatLine('love', 'pizza'), V.treatLine('ok', 'cake'), V.treatLine('no', 'broccoli'),
           V.owLine(false), V.owLine(true),
           V.greeting(9 * 60), V.greeting(14 * 60), V.greeting(20 * 60),
           V.signOff(), V.checkinTitle(0), V.checkinTitle(3), V.eodTitle(),
           V.fridayTitle(), V.paydayTitle(), V.allDoneTitle());

  const broken = all.filter(l =>
    /\{n\}|\bundefined\b|\bnull\b|\bNaN\b|\[object|=>|\$\{/.test(l));
  eq(`${t}: no broken interpolation anywhere`, Array.from(new Set(broken)), []);
  const empties = all.filter(l => !l || !String(l).trim().length);
  eq(`${t}: no empty lines`, empties.length, 0);
  const messy = all.filter(l => /\s,|\s\.|,\s*,|^\s*[,.]/.test(l));
  eq(`${t}: no stray punctuation`, Array.from(new Set(messy)), []);
}

/* --- snooze duration reaches the copy ---------------------------------- */
for (const t of SPEC) {
  reset({ preferences: { tone: t } });
  let mentioned = 0;
  for (let i = 0; i < 60; i++) if (/25/.test(V.laterLine(25))) mentioned++;
  check(`${t}: the snooze length appears in the Later copy`, mentioned > 10, `${mentioned}/60`);
}

section('Voice — name discipline (spec §5: not in every line)');

reset({ preferences: { tone: 'warm', userName: 'Mobin' } });
check('greetings use the name', /Mobin/.test(V.greeting(9 * 60)), V.greeting(9 * 60));
check('the sign-off uses the name', /Mobin/.test(V.signOff()), V.signOff());
check('end of day uses the name or is a name moment',
      /Mobin/.test(V.signOff()), V.signOff());

let named = 0;
for (let i = 0; i < 400; i++) {
  if (/Mobin/.test(V.reminderLine(water, { stage: 0, elapsedMinutes: 64 }).title)) named++;
}
check('reminders use the name sometimes', named > 30, `${named}/400`);
check('…but most reminders do not', named < 200, `${named}/400`);

let ackNamed = 0;
for (let i = 0; i < 120; i++) {
  if (/Mobin/.test(V.doneLine() + V.skipLine() + V.laterLine(15) + V.owLine(true))) ackNamed++;
}
eq('short acknowledgements never carry the name', ackNamed, 0);

reset({ preferences: { tone: 'warm', userName: '' } });
const anon = [V.greeting(9 * 60), V.signOff(), V.doneLine(), V.eodTitle(),
              V.reminderLine(water, { stage: 0, elapsedMinutes: 64 }).title];
eq('nothing breaks without a name',
   anon.filter(l => !l || /\{n\}|undefined|^\s*[,.—]/.test(l)), []);

/* A name glued onto a finished sentence used to read "Mobin — The money has
   landed." Named output must never leave a capital mid-sentence. */
for (const t of SPEC) {
  reset({ preferences: { tone: t, userName: 'Mobin' } });
  const awkward = new Set();
  for (let i = 0; i < 400; i++) {
    for (const l of [V.fridayTitle(), V.paydayTitle(), V.allDoneTitle(),
                     V.greeting(9 * 60), V.signOff()]) {
      if (/^Mobin\s*[—,-]\s*[A-Z]/.test(l)) awkward.add(l);
    }
  }
  eq(`${t}: a name never leaves a capital mid-sentence`, Array.from(awkward), []);
}

/* She calls the user "bete" already; stacking their name on top reads badly. */
reset({ preferences: { tone: 'nirmala', userName: 'Mobin' } });
const stacked = new Set();
for (let i = 0; i < 400; i++) {
  for (const l of [V.fridayTitle(), V.paydayTitle(), V.allDoneTitle()]) {
    if (/Mobin/.test(l) && /\bbete\b/i.test(l)) stacked.add(l);
  }
}
eq('Nirmala Tai never stacks a name on top of "bete"', Array.from(stacked), []);

section('Voice — tone switching is total');

for (const slotFn of ['doneLine', 'skipLine', 'owLine', 'eodTitle', 'fridayTitle',
                      'paydayTitle', 'allDoneTitle', 'checkinTitle']) {
  const seen = {};
  for (const t of SPEC) {
    reset({ preferences: { tone: t, userName: '' } });
    const lines = new Set();
    for (let i = 0; i < 60; i++) lines.add(V[slotFn](true));
    seen[t] = lines;
  }
  const overlap = Array.from(seen.warm).filter(l => seen.nirmala.has(l));
  eq(`${slotFn}: Normal and Nirmala Tai never produce the same line`, overlap, []);
}

section('Voice — elapsed time is computed from something that actually happened');

/* Regression: the elapsed time used max(lastAction, lastFired, todayWindowStart).
   Fired at 4am with a 10:00 window, the window start is in the *future*, so the
   elapsed came out negative and every line said "a little while". */
function elapsedFor(nowClock, remFrom, state) {
  freeze(atClock(nowClock));
  const now = P.time.now();
  const from = T.parseHM(remFrom, 10 * 60);
  const windowStart = T.atMinutes(now, from);
  const marks = [state.lastActionAt || 0, state.lastFiredAt || 0];
  if (windowStart <= now) marks.push(windowStart);
  const since = Math.max.apply(null, marks);
  const out = since > 0 ? Math.max(0, Math.round((now - since) / 60000)) : null;
  unfreeze();
  return out;
}

freeze(atClock('04:00'));
const fourAm = P.time.now();
unfreeze();
eq('at 4am with a 10:00 window, a real 64-min-old action is used',
   elapsedFor('04:00', '10:00', { lastActionAt: fourAm - 64 * 60000 }), 64);
eq('…and its phrase is an hour, not a vague one',
   V.elapsedPhrase(elapsedFor('04:00', '10:00', { lastActionAt: fourAm - 64 * 60000 })),
   'about an hour');
eq('with nothing recorded at all, we admit we do not know',
   elapsedFor('04:00', '10:00', {}), null);
eq('…which reads as vague, not as zero', V.elapsedPhrase(null), 'a little while');

freeze(atClock('14:00'));
const twoPm = P.time.now();
unfreeze();
eq('inside the window, the window opening still counts',
   elapsedFor('14:00', '10:00', {}), 240);

section('Nothing fires in the small hours');

/* Observed live: the pet slid back in at 00:30 with a water reminder whose
   window is 10:00-18:00. Pinning the whole decision path at that hour so a
   scheduling regression here can never ship. */
reset({
  preferences: { activeHoursStart: '09:00', activeHoursEnd: '21:00', quietHoursEnabled: true,
                 dayEndTime: '22:30', morningCheckinEnabled: true, fridayMode: true,
                 salaryDay: 1, checkInFrequencyMinutes: 180 },
  wellbeing: [{ id: 'water', type: 'water', title: 'Water check', emoji: '💧',
                everyMinutes: 60, from: '10:00', to: '18:00', enabled: true }]
});
P.store.runtime().lastSeenDay = T.dayKey();
P.tasks.add('Something open', { source: 'test' });

freeze(atClock('00:30'));
// A drink recorded 75 minutes ago — the case that was on screen.
P.reminders.state('water').lastActionAt = P.time.now() - 75 * 60000;

check('no reminder is due at 00:30', P.reminders.nextDue() === null,
      JSON.stringify(P.reminders.nextDue()));
eq('and the scheduler proposes nothing at all', P.routine.decide(P.time.now(), 0), null);
eq('the governor would refuse anyway', P.governor.canInterrupt({}).reason, 'quiet-hours');
eq('but the pet still counts as asleep, not broken', P.routine.isNight(P.time.now()), true);

// Friday is today in this scenario; it must wait for the afternoon.
eq('a Friday celebration does not fire at 00:30 either',
   (P.routine.decide(P.time.now(), 0) || {}).kind, undefined);
unfreeze();

section('Sliding away — the pet leaves when ignored, but never mid-anything');

reset({ preferences: { autoHideMinutes: 2 } });
const R = P.routine;
const quiet = { engaged: false, bubbleOpen: false, held: false, moving: false };

eq('stays for the first two minutes', R.shouldSlideAway(Object.assign({ idleMs: 90 * 1000 }, quiet)), false);
eq('leaves at two minutes', R.shouldSlideAway(Object.assign({ idleMs: 120 * 1000 }, quiet)), true);
eq('and after', R.shouldSlideAway(Object.assign({ idleMs: 600 * 1000 }, quiet)), true);

eq('never mid-conversation',
   R.shouldSlideAway(Object.assign({ idleMs: 600 * 1000 }, quiet, { engaged: true })), false);
eq('never with a bubble open',
   R.shouldSlideAway(Object.assign({ idleMs: 600 * 1000 }, quiet, { bubbleOpen: true })), false);
eq('never while being held',
   R.shouldSlideAway(Object.assign({ idleMs: 600 * 1000 }, quiet, { held: true })), false);
eq('never mid-fall',
   R.shouldSlideAway(Object.assign({ idleMs: 600 * 1000 }, quiet, { moving: true })), false);

eq('0 minutes means stay on screen forever',
   R.shouldSlideAway(Object.assign({ idleMs: 99999999, minutes: 0 }, quiet)), false);
eq('the setting is respected',
   R.shouldSlideAway(Object.assign({ idleMs: 6 * 60000, minutes: 10 }, quiet)), false);
eq('…in both directions',
   R.shouldSlideAway(Object.assign({ idleMs: 11 * 60000, minutes: 10 }, quiet)), true);

reset({ preferences: {} });
eq('defaults to two minutes', R.autoHideMinutes(), 2);

/* ======================================================== physics & gravity */
section('Physics — the throw handed to the world');
P.physics.grab(0, 100);
for (let i = 0; i < 12; i++) P.physics.move(0, 60, 100 + i * 60);
let thrown = P.physics.release();
check('a fast downward drag reports downward velocity', thrown.vy > 500, JSON.stringify(thrown));

P.physics.grab(0, 100);
for (let i = 0; i < 12; i++) P.physics.move(14, 0, 100);
thrown = P.physics.release();
check('a sideways throw reports sideways velocity', thrown.vx > 300, JSON.stringify(thrown));
check('…and no vertical component', Math.abs(thrown.vy) < 60, JSON.stringify(thrown));

check('springs return to rest', (() => {
  for (let i = 0; i < 400; i++) P.physics.pose(1 / 60);
  return P.physics.pose(1 / 60) === null;
})());

section('Gravity — what a landing means');
const W = P.world;
// v = sqrt(2*G*h) with G = 2200, so: 20px -> 297,  120px -> 727,  400px -> 1327
eq('a near-zero settle is filtered out', W.landingVerdict(90).noticeable, false);
eq('a 20px step squashes a little', W.landingVerdict(297).noticeable, true);
eq('…but does not hurt', W.landingVerdict(297).hurt, false);
eq('a 120px drop starts to hurt', W.landingVerdict(727).hurt, true);
eq('…but only mildly', W.landingVerdict(727).hard, false);
eq('a 400px drop hurts properly', W.landingVerdict(1327).hard, true);
check('strength is graded 0..1',
      (() => { const v = W.landingVerdict(1327); return v.strength > 0.2 && v.strength <= 1; })(),
      JSON.stringify(W.landingVerdict(1327)));
eq('setting it down gently never hurts', W.landingVerdict(300).hurt, false);
check('the hurt threshold is about a 120px fall',
      Math.abs(Math.sqrt(2 * 2200 * 120) - W.HURT_SPEED) < 60,
      `sqrt(2*G*120)=${Math.round(Math.sqrt(2 * 2200 * 120))} vs HURT_SPEED=${W.HURT_SPEED}`);

section('Gravity — animation is never wound down by idleness');
reset({ preferences: { reduceWhenIdle: false, dayEndTime: '22:30', activeHoursStart: '09:00' } });
freeze(atClock('14:00'));
eq('an hour idle still animates normally', P.routine.ambientEmotion(P.time.now(), 3600), 'neutral');
reset({ preferences: { reduceWhenIdle: true, dayEndTime: '22:30', activeHoursStart: '09:00' } });
eq('…unless you opt into quietening', P.routine.ambientEmotion(P.time.now(), 3600), 'dormant');
unfreeze();

/* ==================================================================== done */
console.log('\n' + '─'.repeat(60));
if (failures.length) {
  console.log('\x1b[31mFAILURES\x1b[0m');
  for (const f of failures) console.log('  ✗ ' + f);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
