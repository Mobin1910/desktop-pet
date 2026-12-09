/* Physical feel for the character.

   Two springs — one for offset, one for rotation — driven by how you actually
   move the mouse. Picking the pet up makes it dangle and swing behind your
   hand; letting go lets it wobble to a stop; slamming it down hurts.

   Nothing here moves the window. The shell owns position; this only ever
   contributes a transform delta, so physics can never fling the pet off screen
   or lose its remembered spot. */
window.P = window.P || {};

P.physics = (function () {
  const U = P.util;

  /** A damped spring toward a target. */
  function Spring(k, c) {
    return {
      x: 0, v: 0, target: 0, k: k, c: c,
      step(dt) {
        // Clamp dt so a stalled frame can't explode the integration.
        const h = Math.min(dt, 0.032);
        const a = -this.k * (this.x - this.target) - this.c * this.v;
        this.v += a * h;
        this.x += this.v * h;
        if (Math.abs(this.x - this.target) < 0.01 && Math.abs(this.v) < 0.01) {
          this.x = this.target; this.v = 0;
        }
        return this.x;
      },
      kick(impulse) { this.v += impulse; },
      set(k, c) { this.k = k; this.c = c; }
    };
  }

  // Held: stiff, follows the hand. Released: looser, so it wobbles.
  const HELD    = { pos: [210, 26], rot: [150, 15] };
  const LOOSE   = { pos: [120, 8.5], rot: [95, 6.2] };

  const sx = Spring(LOOSE.pos[0], LOOSE.pos[1]);
  const sy = Spring(LOOSE.pos[0], LOOSE.pos[1]);
  const sr = Spring(LOOSE.rot[0], LOOSE.rot[1]);

  let held = false;
  let vx = 0, vy = 0;           // pointer velocity, px/s (screen space, y down)
  let peakDownVel = 0;          // fastest downward speed seen during this drag
  let dragStartScreenY = 0;
  let lowestY = 0;
  let lastSampleAt = 0;

  /* --------------------------------------------------------------- gestures */

  function grab(screenX, screenY) {
    held = true;
    vx = vy = 0;
    peakDownVel = 0;
    dragStartScreenY = screenY;
    lowestY = screenY;
    lastSampleAt = performance.now();
    sx.set(HELD.pos[0], HELD.pos[1]);
    sy.set(HELD.pos[0], HELD.pos[1]);
    sr.set(HELD.rot[0], HELD.rot[1]);
    // Being picked up is a small surprise.
    sy.kick(-38);
    sr.kick(6);
  }

  /** Called for every pointer move during a drag. */
  function move(dx, dy, screenY) {
    const now = performance.now();
    const dt = Math.max(8, now - lastSampleAt);
    lastSampleAt = now;

    // Smooth the velocity so a jittery mouse doesn't read as violent motion.
    const ivx = (dx / dt) * 1000;
    const ivy = (dy / dt) * 1000;
    vx = U.lerp(vx, ivx, 0.35);
    vy = U.lerp(vy, ivy, 0.35);

    if (vy > peakDownVel) peakDownVel = vy;
    if (screenY > lowestY) lowestY = screenY;

    // Dangle: the body lags behind the hand and leans into the movement.
    sr.target = U.clamp(-vx * 0.016, -19, 19);
    sx.target = U.clamp(-vx * 0.010, -13, 13);
    sy.target = U.clamp(vy * 0.009, -9, 15);
  }

  /**
   * Let go.
   *
   * Landing damage is decided by P.world, which knows where the floor is and
   * how fast the pet was actually going when it got there. All this returns is
   * the throw itself.
   *
   * @returns {vx:number, vy:number} pointer velocity in px/s, y positive = down
   */
  function release() {
    held = false;
    sx.set(LOOSE.pos[0], LOOSE.pos[1]);
    sy.set(LOOSE.pos[0], LOOSE.pos[1]);
    sr.set(LOOSE.rot[0], LOOSE.rot[1]);
    sx.target = sy.target = sr.target = 0;

    // Carry the throw into the spring so the release feels connected.
    sx.kick(U.clamp(-vx * 0.055, -260, 260));
    sy.kick(U.clamp(vy * 0.050, -220, 260));
    sr.kick(U.clamp(-vx * 0.055, -170, 170));

    const thrown = { vx: vx, vy: vy };
    vx = vy = 0;
    return thrown;
  }

  function isHeld() { return held; }

  /** Nudge the springs directly — used by the play layer for pets and feeding. */
  function bump(opts) {
    const o = opts || {};
    if (o.y) sy.kick(o.y);
    if (o.x) sx.kick(o.x);
    if (o.rot) sr.kick(o.rot);
  }

  /* ------------------------------------------------------------ frame output */

  /** Engine pose provider: called once per rendered frame. */
  function pose(dt) {
    const x = sx.step(dt);
    const y = sy.step(dt);
    const r = sr.step(dt);

    if (x === 0 && y === 0 && r === 0 && !held) return null;   // let the engine idle

    // Stretch along the direction of travel — the classic squash-and-stretch
    // cue that makes weight readable. Kept small so artwork stays intact.
    const stretch = U.clamp(Math.abs(sy.v) / 2600, 0, 0.055);
    const sign = sy.v > 0 ? 1 : -1;

    return {
      tx: x, ty: y, rot: r,
      sy: 1 + stretch * sign,
      sx: 1 - stretch * sign * 0.7
    };
  }

  /** True while anything is still settling. */
  function isSettling() {
    return held || Math.abs(sx.v) > 0.5 || Math.abs(sy.v) > 0.5 || Math.abs(sr.v) > 0.5 ||
           sx.x !== 0 || sy.x !== 0 || sr.x !== 0;
  }

  return { grab, move, release, pose, isHeld, bump, isSettling };
})();
