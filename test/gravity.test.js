/* Integration test for the gravity body.
   Drives the real world.js step loop with a controlled clock and a fake shell
   that clamps exactly like PetController does, then checks the trajectory.
   Run:  node test/gravity.test.js  */

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'Web', 'js');

global.window = global;

/* ---------------------------------------------------------- controlled clock */
let clock = 0;                       // ms
const rafQueue = [];
global.performance = { now: () => clock };
global.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
global.cancelAnimationFrame = () => {};
global.setTimeout = (fn) => 0;       // world uses it only for lazy restarts
global.clearTimeout = () => {};
global.setInterval = () => 0;
global.clearInterval = () => {};

/* ------------------------------------------------------------- fake shell ---
   Mirrors PetController: applies the delta, clamps to the display, and returns
   what it actually did. Floor at altitude 0, 600px of travel either side. */
const shell = { altitude: 0, x: 0, LEFT: 600, RIGHT: 600 };
const applied = [];

global.Bridge = {
  call: async (op, payload) => {
    if (op !== 'pet.dragBy') return true;
    const before = { alt: shell.altitude, x: shell.x };
    // CSS dy is downward; altitude is upward.
    shell.altitude = Math.max(0, shell.altitude - payload.dy);
    shell.x = Math.min(shell.RIGHT, Math.max(-shell.LEFT, shell.x + payload.dx));
    applied.push({ t: clock, alt: shell.altitude, x: shell.x });
    return {
      dx: shell.x - before.x,
      dy: -(shell.altitude - before.alt),
      altitude: shell.altitude,
      roomLeft: shell.x + shell.LEFT,
      roomRight: shell.RIGHT - shell.x
    };
  },
  on: () => () => {}
};

for (const f of ['core/util.js', 'core/time.js', 'core/events.js', 'core/store.js',
                 'state/machine.js', 'character/physics.js', 'domain/tasks.js',
                 'domain/interruptions.js', 'domain/reminders.js',
                 'domain/conversation.js', 'domain/routine.js', 'character/world.js']) {
  eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
}

/* ------------------------------------------------------------------- stubs */
const calls = { impact: [], play: [], bump: [] };
P.engine = { play: (n, o) => calls.play.push(n), enabled: true,
             charRect: () => ({ x: 0, y: 0, w: 100, h: 150 }), setEmotion: () => {},
             getEmotion: () => 'neutral' };
P.play = { impact: (s) => calls.impact.push(s) };
P.bubble = { isOpen: () => false };
const realBump = P.physics.bump;
P.physics.bump = (o) => { calls.bump.push(o); realBump(o); };

P.store.init({ state: { onboarded: true, character: {}, preferences: {}, wellbeing: [],
                        tasks: [], sessions: [], runtime: {} } });

/* ------------------------------------------------------------------ harness */
let pass = 0, fail = 0; const failures = [];
function check(n, c, d) { if (c) pass++; else { fail++; failures.push(n + (d ? '  → ' + d : '')); } }
function eq(n, g, w) { const ok = JSON.stringify(g) === JSON.stringify(w);
  check(n, ok, ok ? '' : `got ${JSON.stringify(g)} want ${JSON.stringify(w)}`); }

/** Advance the simulation by n frames of 1/60s, flushing promises each frame. */
async function frames(n) {
  for (let i = 0; i < n; i++) {
    clock += 1000 / 60;
    const due = rafQueue.splice(0, rafQueue.length);
    for (const fn of due) fn(clock);
    await Promise.resolve(); await Promise.resolve();   // let .then reconcile
  }
}

/** Lift the pet to a given height and let go. */
async function dropFrom(height) {
  applied.length = 0;
  calls.impact.length = 0; calls.play.length = 0; calls.bump.length = 0;
  shell.altitude = height; shell.x = 0;
  P.world.applySettings();
  P.world.grab();
  P.world.onDragApplied({ altitude: height, roomLeft: 600, roomRight: 600 });
  P.world.release(0, 0);          // released from rest, no throw
  await frames(240);
}

(async () => {
  console.log('\x1b[1mGravity — a 400px drop\x1b[0m');
  await dropFrom(400);

  const alts = applied.map(a => a.alt);
  check('the pet actually moved', applied.length > 10, `${applied.length} updates`);
  check('it descended monotonically at first',
        alts[0] > alts[3] && alts[3] > alts[6], alts.slice(0, 8).map(Math.round).join(' → '));
  check('it reached the floor', Math.min(...alts) === 0);

  // Free fall from 400px with G=2200: t = sqrt(2h/G) ≈ 0.603 s
  const firstGround = applied.find(a => a.alt === 0);
  const tFall = (firstGround.t - applied[0].t) / 1000;
  check('fall time matches sqrt(2h/g) within 15%',
        Math.abs(tFall - 0.603) / 0.603 < 0.15, `${tFall.toFixed(3)}s vs 0.603s`);

  // After first touching down it must come back up — that's the bounce.
  const iGround = alts.indexOf(0);
  const afterBounce = Math.max(...alts.slice(iGround, iGround + 25));
  check('it bounced', afterBounce > 8, `peak after landing = ${afterBounce.toFixed(1)}px`);
  check('the bounce is damped, not perpetual', afterBounce < 400 * 0.35,
        `${afterBounce.toFixed(1)}px from 400px`);

  eq('it ends at rest on the floor', Math.round(alts[alts.length - 1]), 0);
  check('it stopped simulating once settled', !P.world.isMoving());

  check('a 400px drop hurt it', calls.impact.length >= 1, JSON.stringify(calls.impact));
  check('…with meaningful strength', calls.impact[0] > 0.3, String(calls.impact[0]));
  check('landing squashed the artwork', calls.bump.length >= 1);

  console.log('\n\x1b[1mGravity — set down gently\x1b[0m');
  await dropFrom(15);
  check('a 15px placement does not hurt', calls.impact.length === 0, JSON.stringify(calls.impact));
  check('…but it still settles to the floor', shell.altitude === 0);

  console.log('\n\x1b[1mGravity — thrown sideways\x1b[0m');
  applied.length = 0;
  shell.altitude = 300; shell.x = 0;
  P.world.grab();
  P.world.onDragApplied({ altitude: 300, roomLeft: 600, roomRight: 600 });
  P.world.release(900, 0);                 // 900 px/s to the right
  await frames(240);
  check('it travelled to the right', shell.x > 60, `x = ${shell.x}`);
  check('it landed on the floor', shell.altitude === 0, `alt = ${shell.altitude}`);
  check('friction brought it to a stop', !P.world.isMoving());

  console.log('\n\x1b[1mGravity — walls\x1b[0m');
  applied.length = 0;
  shell.altitude = 0; shell.x = 560;       // 40px from the right wall
  P.world.grab();
  P.world.onDragApplied({ altitude: 0, roomLeft: 1160, roomRight: 40 });
  P.world.release(2000, 0);                // hurled at the wall
  await frames(240);
  check('it did not pass through the wall', shell.x <= 600, `x = ${shell.x}`);
  check('it bounced back off it', shell.x < 600, `x = ${shell.x}`);

  console.log('\n' + '─'.repeat(60));
  if (failures.length) { console.log('\x1b[31mFAILURES\x1b[0m'); for (const f of failures) console.log('  ✗ ' + f); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
