/* The world the pet lives in.

   The pet is not parked at an arbitrary point — it stands on the bottom of the
   screen, drifts along it, and obeys gravity. Pick it up and let go and it
   falls, lands, and complains.

   Division of labour:
     · this module integrates the body and asks the shell to move the window
     · the shell clamps to the display, so the ground and the side walls are
       enforced in exactly one place and the pet can never leave the screen
     · P.physics handles how the *artwork* reacts (dangle, wobble, squash)

   Vertical motion moves the window rather than the transform, because the
   window has to follow the character or the bubble would end up detached. */
window.P = window.P || {};

P.world = (function () {
  const U = P.util;

  const G              = 2200;   // px/s² downward
  const RESTITUTION    = 0.34;   // bounciness on landing
  const WALL_BOUNCE    = 0.45;
  const GROUND_DAMPING = 5.5;    // horizontal slowdown while touching the floor
  const AIR_DAMPING    = 0.28;
  const MAX_SPEED      = 3200;
  const REST_VY        = 42;     // below this a bounce becomes a rest
  const REST_VX        = 7;

  /* A landing needs about a 120px drop before it registers as one, so setting
     the pet down gently never hurts it. v = sqrt(2*G*h). */
  const HURT_SPEED     = 720;
  const HARD_SPEED     = 1250;

  let vx = 0, vy = 0;            // px/s, y positive = upward
  let altitude = 0;              // px above the floor
  let roomLeft = 999, roomRight = 999;
  let held = false;
  let paused = false;
  let enabled = true;
  let wanderEnabled = true;

  let raf = null;
  let wanderTimer = null;
  let lastT = 0;
  let pendingDX = 0, pendingDY = 0;   // sub-pixel accumulators
  let nextWanderAt = 0;
  let landedGuard = 0;

  /* --------------------------------------------------------------- settings */

  function applySettings() {
    const p = P.store.prefs();
    enabled = p.gravity !== false;
    wanderEnabled = p.wander !== false;
    if (!enabled) { vx = vy = 0; clearTimeout(wanderTimer); wanderTimer = null; stop(); }
    else { scheduleWander(); start(); }
  }

  /** Authoritative geometry from the shell, trusted whenever we're at rest. */
  function onStage(stage) {
    roomLeft = stage.roomLeft == null ? roomLeft : stage.roomLeft;
    roomRight = stage.roomRight == null ? roomRight : stage.roomRight;
    if (!held && !isAirborne() && stage.roomBelow != null) altitude = Math.max(0, stage.roomBelow);
  }

  const isAirborne = () => altitude > 0.75 || Math.abs(vy) > REST_VY;
  const isMoving = () => held || isAirborne() || Math.abs(vx) > REST_VX;

  /* --------------------------------------------------------------- gestures */

  function grab() {
    held = true;
    vx = vy = 0;
    start();
  }

  /** Called while dragging, with the delta the shell actually applied. */
  function onDragApplied(info) {
    if (!info) return;
    if (info.altitude != null) altitude = Math.max(0, info.altitude);
    if (info.roomLeft != null) roomLeft = info.roomLeft;
    if (info.roomRight != null) roomRight = info.roomRight;
  }

  /**
   * Let go. Hand over the pointer velocity so a throw carries.
   * @param pvx,pvy pointer velocity in px/s, screen space (y positive = down)
   */
  function release(pvx, pvy) {
    held = false;
    vx = U.clamp(pvx * 0.85, -2200, 2200);
    vy = U.clamp(-pvy * 0.85, -2600, 2600);   // flip to world space
    scheduleWander();
    start();
  }

  /* ---------------------------------------------------------------- wander */

  function scheduleWander() {
    nextWanderAt = performance.now() + 26000 + Math.random() * 46000;
  }

  /** A small hop along the floor. This is the "slides around" behaviour. */
  function wander() {
    scheduleWander();
    if (!enabled || paused || !wanderEnabled || held || isAirborne()) return;
    if (P.machine.isEngaged() || P.bubble.isOpen()) return;
    if (P.routine.isNight(P.time.now())) return;   // it sleeps at night

    // Head away from whichever wall is closest, so it never bunches in a corner.
    let dir = roomLeft < 160 ? 1 : (roomRight < 160 ? -1 : (Math.random() < 0.5 ? -1 : 1));
    vx = dir * (110 + Math.random() * 190);
    vy = 190 + Math.random() * 130;             // a little hop with it
    P.engine.play('tinyHop', { gain: 0.8 });
    start();
  }

  /* ------------------------------------------------------------- integrate */

  /** Freeze the body while the shell is animating the window itself. */
  function setPaused(v) {
    paused = !!v;
    if (paused) { vx = 0; vy = 0; stop(); }
    else { scheduleWander(); start(); }
  }

  function start() {
    if (raf || !enabled || paused) return;
    lastT = performance.now();
    raf = requestAnimationFrame(step);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    pendingDX = pendingDY = 0;
    // At rest the body costs nothing: a single timer waits for the next wander
    // instead of a frame loop that wakes up only to discover it has no work.
    armWanderTimer();
  }

  function armWanderTimer() {
    clearTimeout(wanderTimer);
    if (!enabled || !wanderEnabled) return;
    const delay = Math.max(1500, nextWanderAt - performance.now());
    wanderTimer = setTimeout(() => {
      wanderTimer = null;
      if (!enabled) return;
      wander();
      if (!isMoving()) armWanderTimer();
    }, delay);
  }

  function step(now) {
    const dt = Math.min(0.032, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    if (!enabled || paused) { raf = null; return; }

    if (held) {
      // The drag handler owns position while held; just keep the loop warm so
      // wandering resumes cleanly and nothing is left mid-integration.
      raf = requestAnimationFrame(step);
      return;
    }

    if (now > nextWanderAt) wander();

    if (!isMoving()) { stop(); return; }

    // --- vertical -----------------------------------------------------------
    vy -= G * dt;
    vy = U.clamp(vy, -MAX_SPEED, MAX_SPEED);
    let nextAlt = altitude + vy * dt;

    let landedSpeed = 0;
    if (nextAlt <= 0) {
      landedSpeed = Math.abs(vy);
      nextAlt = 0;
      if (landedSpeed > REST_VY) {
        vy = landedSpeed * RESTITUTION;          // bounce
      } else {
        vy = 0;                                  // settle
      }
      onLanded(landedSpeed);
    }

    // --- horizontal ---------------------------------------------------------
    const damping = nextAlt <= 0.75 ? GROUND_DAMPING : AIR_DAMPING;
    vx -= vx * damping * dt;
    if (Math.abs(vx) < REST_VX) vx = 0;

    let dx = vx * dt;

    // Bounce off the sides. The shell clamps too, but reflecting here is what
    // makes it read as a wall rather than the pet getting stuck.
    if (dx < 0 && roomLeft + dx < 0) { dx = -roomLeft; vx = -vx * WALL_BOUNCE; }
    if (dx > 0 && roomRight - dx < 0) { dx = roomRight; vx = -vx * WALL_BOUNCE; }

    const dy = -(nextAlt - altitude);            // screen y grows downward
    altitude = nextAlt;

    move(dx, dy);
    raf = requestAnimationFrame(step);
  }

  /** Send whole-pixel deltas to the shell, keeping the remainder for next frame. */
  function move(dx, dy) {
    pendingDX += dx;
    pendingDY += dy;
    const ix = Math.trunc(pendingDX);
    const iy = Math.trunc(pendingDY);
    if (!ix && !iy) return;
    pendingDX -= ix;
    pendingDY -= iy;

    Bridge.call('pet.dragBy', { dx: ix, dy: iy, physics: true })
      .then(onDragApplied)
      .catch(() => {});
  }

  /* ---------------------------------------------------------------- landing */

  /** Pure: what a landing at this speed means. Kept separate so it is testable. */
  function landingVerdict(speed) {
    if (speed < 120) return { noticeable: false, hurt: false, hard: false, strength: 0 };
    if (speed < HURT_SPEED) return { noticeable: true, hurt: false, hard: false, strength: 0 };
    const strength = U.clamp((speed - HURT_SPEED) / (HARD_SPEED * 1.6 - HURT_SPEED), 0.15, 1);
    return { noticeable: true, hurt: true, hard: speed >= HARD_SPEED, strength };
  }

  function onLanded(speed) {
    // Guard against reporting the same landing on consecutive frames.
    const now = performance.now();
    if (now - landedGuard < 220) return;
    landedGuard = now;

    const v = landingVerdict(speed);
    if (!v.noticeable) return;

    // Squash proportional to the arrival speed.
    P.physics.bump({ y: U.clamp(speed / 1600, 0.15, 1) * 78 });

    if (v.hurt) P.play.impact(v.strength);
    else P.engine.play('tinyHop', { gain: 0.5 });

    P.events.emit('LANDED', { speed: speed, hurt: v.hurt });
  }

  /** Put the pet on the floor now — used on launch and after a display change. */
  function settleToGround() {
    if (!enabled) return;
    vx = vy = 0;
    if (altitude > 0.75) { vy = 0; start(); }     // let it fall naturally
  }

  return { applySettings, onStage, grab, onDragApplied, release, wander,
           settleToGround, isAirborne, isMoving, start, stop, setPaused, landingVerdict,
           HURT_SPEED, HARD_SPEED,
           get altitude() { return altitude; },
           get velocity() { return { vx, vy }; } };
})();
