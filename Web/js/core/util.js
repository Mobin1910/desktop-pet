/* Small shared helpers. Everything hangs off a single global namespace so the
   pet window can run as classic scripts (no module/CORS problems on file://). */
window.P = window.P || {};

P.util = (function () {
  const uid = (prefix) =>
    prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const lerp = (a, b, t) => a + (b - a) * t;

  // Easing used by the one-shot animations.
  const ease = {
    outCubic:  t => 1 - Math.pow(1 - t, 3),
    inOutCubic: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    outBack:   t => { const c = 1.70158 + 1; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    outElastic: t => {
      if (t === 0 || t === 1) return t;
      const p = 0.36;
      return Math.pow(2, -10 * t) * Math.sin((t - p / 4) * (2 * Math.PI) / p) + 1;
    },
    // A settled bounce that never overshoots downwards.
    bounce: t => {
      const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
      return n * (t -= 2.625 / d) * t + .984375;
    }
  };

  function debounce(fn, ms) {
    let t = null;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Directional token similarity, used to match what the user *said* against
     an existing task title. `query` is the user's phrase; `candidate` is the
     stored title.

     It is deliberately asymmetric. People refer to tasks by a fragment — "the
     invoice", "John" — so what matters is how much of the *query* is accounted
     for, not how much of the title is covered. Weighting purely by the longer
     side made "invoice" score 0.25 against "Send the Q3 invoice to Priya" and
     miss it entirely; coverage of the query is the signal, with a small bonus
     for also being specific to the title. */
  function similarity(query, candidate) {
    const norm = s => String(s || '').toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1 && !STOP.has(w));

    const A = Array.from(new Set(norm(query)));
    const B = Array.from(new Set(norm(candidate)));
    if (!A.length || !B.length) return 0;

    const setB = new Set(B);
    let hits = 0;
    for (const w of A) {
      if (setB.has(w)) { hits += 1; continue; }
      // Partial credit for a shared stem: "present" ~ "presentation".
      for (const w2 of setB) {
        if (w.length > 3 && w2.length > 3 && (w2.startsWith(w) || w.startsWith(w2))) { hits += 0.7; break; }
      }
    }
    if (!hits) return 0;

    const coverage = clamp(hits / A.length, 0, 1);   // how much of the phrase landed
    const focus    = clamp(hits / B.length, 0, 1);   // how specific it was to this title
    return coverage * 0.75 + focus * 0.25;
  }

  const STOP = new Set(['the','a','an','my','me','i','to','for','of','and','is','it','that','this','on','at','in',
                        'do','did','done','finish','finished','complete','completed','task','please','just','get','got']);

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /** How long a message stays up, in ms. Clamped so it can never be so short
      that a line vanishes before it is read, nor long enough to feel stuck. */
  function dwellMs(seconds) {
    const n = Number(seconds);
    return clamp(isNaN(n) ? 45 : n, 3, 300) * 1000;
  }

  /** A backing-off nudge deliberately leaves sooner than everything else —
      lingering would undercut the point of it letting go. Never longer than the
      user's general dwell, so lowering that still shortens this. */
  const LETTING_GO_MS = 14000;
  function lettingGoMs(dwell) { return Math.min(LETTING_GO_MS, dwell); }

  return { uid, clamp, lerp, ease, debounce, escapeHTML, similarity, pick,
           dwellMs, lettingGoMs, LETTING_GO_MS, STOP };
})();
