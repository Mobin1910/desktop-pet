/* Animation presets.

   Every preset returns a *transform delta*, never a filter and never a pixel
   operation. The uploaded artwork is only ever translated, rotated, uniformly
   or near-uniformly scaled, and (rarely) faded. That is what keeps any PNG
   looking like itself.

   Delta shape: { tx, ty, rot, sx, sy, op }
     tx/ty  px, added
     rot    degrees, added
     sx/sy  multipliers, multiplied together across layers
     op     opacity multiplier

   Idle presets are continuous:  fn(seconds, amp) -> delta
   One-shots are finite:         { ms, fn(progress 0..1, amp) -> delta }
*/
window.P = window.P || {};

P.presets = (function () {
  const TAU = Math.PI * 2;
  const sin = (t, period) => Math.sin((t / period) * TAU);
  const cos = (t, period) => Math.cos((t / period) * TAU);
  const E = P.util.ease;

  /* ------------------------------------------------------------------ idle */
  /* Amplitudes are deliberately small. At the default "low" intensity the
     multiplier is 0.55, so breathing is a ~1% scale change — legible as life,
     invisible as motion while you work. */

  const idle = {
    breathing: (t, a) => {
      const s = sin(t, 3.8);
      return { ty: -1.4 * a * s, sx: 1 - 0.013 * a * s, sy: 1 + 0.019 * a * s };
    },

    floating: (t, a) => ({
      ty: -5.0 * a * sin(t, 2.9),
      rot: 0.55 * a * sin(t, 4.4),
      sy: 1 + 0.006 * a * cos(t, 2.9)
    }),

    sway: (t, a) => ({
      rot: 1.5 * a * sin(t, 3.5),
      tx: 1.6 * a * sin(t, 3.5),
      ty: -0.8 * a * Math.abs(sin(t, 1.75))
    }),

    tinyBounce: (t, a) => {
      const p = Math.abs(sin(t, 1.6));
      const lift = Math.pow(p, 1.5);
      return { ty: -4.2 * a * lift, sy: 1 - 0.022 * a * (1 - lift), sx: 1 + 0.016 * a * (1 - lift) };
    },

    rocking: (t, a) => ({
      rot: 2.0 * a * sin(t, 2.4),
      ty: -1.0 * a * Math.abs(cos(t, 1.2)),
      sy: 1 + 0.007 * a * sin(t, 2.4)
    }),

    /* Night-time: everything slows and settles a little lower. */
    sleepy: (t, a) => {
      const s = sin(t, 6.4);
      return { ty: 1.2 - 2.2 * a * s, sy: 1 + 0.014 * a * s, sx: 1 - 0.009 * a * s, rot: 0.5 * a * sin(t, 9.1) };
    },

    /* Just been dropped. Slumped and slow — recovers by itself. */
    hurt: (t, a) => {
      const s = sin(t, 2.6);
      return { ty: 3.0 - 1.2 * a * s, rot: -2.6 + 0.9 * a * sin(t, 3.7),
               sy: 1 - 0.020 * a, sx: 1 + 0.014 * a };
    },

    sad: (t, a) => {
      const s = sin(t, 4.8);
      return { ty: 1.8 - 1.4 * a * s, rot: -1.5 * a * sin(t, 6.2), sy: 1 + 0.010 * a * s };
    },

    /* Long inactivity: barely there. */
    dormant: (t, a) => ({ ty: -0.9 * a * sin(t, 7.5), sy: 1 + 0.006 * a * sin(t, 7.5) }),

    /* While a request is being processed. */
    thinking: (t, a) => ({
      rot: 1.7 * a * sin(t, 1.5),
      ty: -2.0 * a * Math.abs(sin(t, 0.75)),
      tx: 0.8 * a * sin(t, 3.0)
    }),

    /* Attention-seeking hold: leans slightly toward the user, breathing faster. */
    curious: (t, a) => {
      const s = sin(t, 2.1);
      return { ty: -2.4 * a * s, rot: 1.1 * a * sin(t, 2.6), sy: 1 + 0.016 * a * s, sx: 1 - 0.011 * a * s };
    },

    /* Sustained happy glow after a completion. */
    pleased: (t, a) => {
      const s = sin(t, 1.9);
      return { ty: -3.0 * a * Math.abs(s), sy: 1 + 0.020 * a * s, sx: 1 - 0.013 * a * s, rot: 0.9 * a * sin(t, 3.1) };
    },

    /* Friday / payday: springy, still not silly. */
    excited: (t, a) => {
      const p = Math.abs(sin(t, 0.86));
      return { ty: -7.5 * a * Math.pow(p, 1.4), rot: 2.2 * a * sin(t, 1.7),
               sy: 1 - 0.030 * a * (1 - p), sx: 1 + 0.024 * a * (1 - p) };
    }
  };

  const idleNames = ['breathing', 'floating', 'sway', 'tinyBounce', 'rocking'];

  /* -------------------------------------------------------------- one-shots */

  const oneshot = {
    /* ATTENTION */
    bounce: { ms: 640, fn: (p, a) => {
      const up = Math.sin(Math.PI * Math.min(1, p * 1.15));
      const land = p > 0.75 ? (p - 0.75) / 0.25 : 0;
      return { ty: -15 * a * up, sy: 1 - 0.05 * a * land * (1 - land) * 4, sx: 1 + 0.04 * a * land * (1 - land) * 4 };
    }},

    wiggle: { ms: 720, fn: (p, a) => ({
      rot: 6.5 * a * Math.sin(p * Math.PI * 6) * (1 - p),
      tx: 1.6 * a * Math.sin(p * Math.PI * 6) * (1 - p)
    })},

    lean: { ms: 950, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { rot: 4.5 * a * env, tx: 3.0 * a * env, sy: 1 + 0.012 * a * env };
    }},

    popIn: { ms: 540, fn: (p, a) => {
      const e = E.outBack(p);
      return { sx: 0.82 + 0.18 * e, sy: 0.82 + 0.18 * e, op: Math.min(1, p * 2.2), ty: 10 * (1 - e) };
    }},

    popOut: { ms: 300, fn: (p) => {
      const e = E.outCubic(p);
      return { sx: 1 - 0.14 * e, sy: 1 - 0.14 * e, op: 1 - e * 0.92, ty: 6 * e };
    }},

    /* Notices you and moves a step closer. */
    approach: { ms: 780, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { sx: 1 + 0.035 * a * env, sy: 1 + 0.035 * a * env, ty: -4 * a * env, rot: -1.4 * a * env };
    }},

    nod: { ms: 520, fn: (p, a) => {
      const s = Math.sin(p * Math.PI * 2);
      return { ty: 3.0 * a * s, rot: 1.6 * a * s };
    }},

    /* A blink stand-in for flat artwork: a 1.5% vertical squash for two frames.
       Reads as a blink, far too small to register as distortion. */
    blink: { ms: 150, fn: (p) => {
      const s = Math.sin(Math.PI * p);
      return { sy: 1 - 0.017 * s, sx: 1 + 0.006 * s };
    }},

    /* HAPPY */
    happyHop: { ms: 700, fn: (p, a) => {
      const up = Math.sin(Math.PI * p);
      return { ty: -18 * a * up, rot: 3.0 * a * Math.sin(p * Math.PI * 2),
               sy: 1 + 0.03 * a * up, sx: 1 - 0.02 * a * up };
    }},

    /* CELEBRATION */
    jump: { ms: 820, fn: (p, a) => {
      const launch = P.util.clamp(p / 0.62, 0, 1);
      const arc = Math.sin(Math.PI * launch);
      const land = p > 0.62 ? (p - 0.62) / 0.38 : 0;
      const squash = Math.sin(Math.PI * land);
      return { ty: -34 * a * arc,
               sy: 1 + 0.05 * a * arc - 0.09 * a * squash,
               sx: 1 - 0.035 * a * arc + 0.07 * a * squash,
               rot: 2.0 * a * Math.sin(p * Math.PI) };
    }},

    spin: { ms: 950, fn: (p, a) => {
      const e = E.inOutCubic(p);
      return { rot: 360 * e, ty: -12 * a * Math.sin(Math.PI * p),
               sx: 1 - 0.03 * Math.sin(Math.PI * p), sy: 1 + 0.03 * Math.sin(Math.PI * p) };
    }},

    excitedShake: { ms: 900, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { tx: 4.5 * a * Math.sin(p * Math.PI * 12) * env,
               rot: 4.0 * a * Math.sin(p * Math.PI * 10) * env,
               ty: -5 * a * env };
    }},

    /* Two hops then a small spin — reserved for Friday and payday. */
    party: { ms: 1750, fn: (p, a) => {
      if (p < 0.30) { const q = p / 0.30; return { ty: -26 * a * Math.sin(Math.PI * q), sy: 1 + 0.04 * a * Math.sin(Math.PI * q) }; }
      if (p < 0.58) { const q = (p - 0.30) / 0.28; return { ty: -20 * a * Math.sin(Math.PI * q), rot: 4 * a * Math.sin(Math.PI * q) }; }
      const q = (p - 0.58) / 0.42;
      const e = E.inOutCubic(q);
      return { rot: 360 * e, ty: -10 * a * Math.sin(Math.PI * q) };
    }},

    /* ENTER / EXIT — the slide the pet does when it comes to say something. */
    slideIn: { ms: 620, fn: (p, a, opt) => {
      const dir = (opt && opt.dir) || 'up';
      const e = E.outBack(P.util.clamp(p * 1.05, 0, 1));
      const d = 1 - e;
      const dist = 26;
      const v = { up: { ty: dist * d }, down: { ty: -dist * d },
                  left: { tx: dist * d }, right: { tx: -dist * d } }[dir] || { ty: dist * d };
      return Object.assign({ op: Math.min(1, p * 2.6) }, v);
    }},

    slideOut: { ms: 400, fn: (p, a, opt) => {
      const dir = (opt && opt.dir) || 'down';
      const e = E.outCubic(p);
      const dist = 18;
      const v = { up: { ty: -dist * e }, down: { ty: dist * e },
                  left: { tx: -dist * e }, right: { tx: dist * e } }[dir] || { ty: dist * e };
      return Object.assign({ op: 1 - 0.35 * e }, v);
    }},

    /* Gentle "I heard you" acknowledgement. */
    acknowledge: { ms: 420, fn: (p, a) => {
      const s = Math.sin(Math.PI * p);
      return { sy: 1 - 0.028 * a * s, sx: 1 + 0.022 * a * s, ty: 2 * a * s };
    }},

    /* Used when something has been ignored a few times. Concerned, not scolding:
       a slow lean-in, nothing sharp. */
    concerned: { ms: 1100, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { rot: -3.0 * a * env, ty: 1.5 * a * env, sy: 1 - 0.012 * a * env };
    }},

    /* Landed hard. A deep squash that recovers in two smaller rebounds — the
       only place in the app where scaling goes beyond a few percent, because
       impact has to be legible. */
    impact: { ms: 900, fn: (p, a) => {
      const hit = p < 0.16 ? Math.sin((p / 0.16) * Math.PI * 0.5) : Math.max(0, 1 - (p - 0.16) / 0.5);
      const wobble = Math.sin(p * Math.PI * 5) * Math.max(0, 1 - p) * 0.35;
      return {
        sy: 1 - 0.16 * a * hit,
        sx: 1 + 0.13 * a * hit,
        ty: 5 * a * hit,
        rot: 5.5 * a * wobble
      };
    }},

    /* A little shrug — used when the pet gives up on a reminder. Lifts, tilts,
       settles. Reads as "fine, your call" without a word. */
    shrug: { ms: 700, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { ty: -4.0 * a * env,
               rot: 3.4 * a * Math.sin(p * Math.PI * 2),
               sy: 1 - 0.014 * a * env,
               sx: 1 + 0.010 * a * env };
    }},

    /* Touching down after a small hop or a wander step. */
    tinyHop: { ms: 340, fn: (p, a) => {
      const land = Math.sin(Math.PI * p);
      return { sy: 1 - 0.045 * a * land, sx: 1 + 0.036 * a * land, ty: 2.2 * a * land };
    }},

    /* Eating something. Quick, greedy. */
    chomp: { ms: 460, fn: (p, a) => {
      const s1 = Math.sin(p * Math.PI * 3);
      return { sy: 1 - 0.055 * a * Math.abs(s1), sx: 1 + 0.045 * a * Math.abs(s1),
               ty: 2.5 * a * Math.abs(s1), rot: 2.2 * a * s1 };
    }},

    /* Settling in for the night. */
    yawn: { ms: 1400, fn: (p, a) => {
      const env = Math.sin(Math.PI * p);
      return { sy: 1 + 0.035 * a * env, sx: 1 - 0.02 * a * env, ty: -3 * a * env, rot: 1.5 * a * env };
    }}
  };

  /* Named animation slots the user can configure in settings. */
  const catalog = {
    idle:        ['breathing', 'floating', 'sway', 'tinyBounce', 'rocking'],
    attention:   ['bounce', 'wiggle', 'lean', 'popIn', 'approach', 'nod'],
    celebration: ['jump', 'spin', 'excitedShake', 'party', 'happyHop']
  };

  /* Emotional state -> which idle loop runs and how strongly. */
  const emotions = {
    neutral:     { idle: null,        gain: 1.00 },   // null = use the user's chosen idle
    curious:     { idle: 'curious',   gain: 1.10 },
    happy:       { idle: 'pleased',   gain: 1.15 },
    excited:     { idle: 'excited',   gain: 1.30 },
    concerned:   { idle: 'sway',      gain: 0.70 },
    sleepy:      { idle: 'sleepy',    gain: 0.55 },
    dormant:     { idle: 'dormant',   gain: 0.45 },
    thinking:    { idle: 'thinking',  gain: 1.00 },
    celebrating: { idle: 'excited',   gain: 1.40 },
    hurt:        { idle: 'hurt',      gain: 0.75 },
    sad:         { idle: 'sad',       gain: 0.60 }
  };

  const intensity = { off: 0, low: 0.55, medium: 1.0, high: 1.7 };

  return { idle, oneshot, catalog, emotions, intensity, idleNames };
})();
