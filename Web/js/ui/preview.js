/* A miniature of the character engine for the settings/onboarding window.

   It shares the preset library with the real engine so what you see here is
   exactly what you get on the desktop — but it has no bridge dependency, so it
   can run before a character has ever been saved. */
window.P = window.P || {};

P.preview = (function () {
  let img, motion, shadow;
  let raf = null, t0 = 0;
  let amp = P.presets.intensity.low;
  let idleName = 'breathing';
  let emotion = 'neutral';
  let enabled = true;
  let flip = false;
  const overlays = [];

  function mount(nodes) {
    img = nodes.img; motion = nodes.motion; shadow = nodes.shadow;
    start();
  }

  function setImage(src, heightPx) {
    if (!img) return;
    img.src = src;
    img.style.height = (heightPx || 120) + 'px';
    img.onload = () => {
      const w = img.offsetWidth || 100;
      if (shadow) {
        shadow.style.width = Math.round(w * 0.82) + 'px';
        shadow.style.height = Math.max(6, Math.round(img.offsetHeight * 0.09)) + 'px';
      }
    };
  }

  function setHeight(px) {
    if (img) img.style.height = px + 'px';
    if (shadow && img) {
      shadow.style.width = Math.round((img.offsetWidth || 100) * 0.82) + 'px';
      shadow.style.height = Math.max(6, Math.round(px * 0.09)) + 'px';
    }
  }

  function config(opts) {
    if (opts.intensity && P.presets.intensity[opts.intensity] != null) amp = P.presets.intensity[opts.intensity];
    if (opts.idle && P.presets.idle[opts.idle]) idleName = opts.idle;
    if (opts.emotion && P.presets.emotions[opts.emotion]) emotion = opts.emotion;
    if (opts.enabled != null) { enabled = !!opts.enabled; if (enabled) start(); }
    if (opts.flip != null) flip = !!opts.flip;
  }

  function play(name, gain) {
    const def = P.presets.oneshot[name];
    if (!def || !enabled) return;
    overlays.push({ start: performance.now(), ms: def.ms, fn: def.fn, gain: gain || 1, opt: {} });
    start();
  }

  function start() { if (!raf) { t0 = t0 || performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = null; }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!motion) return;
    if (!enabled) {
      motion.style.transform = `scale(${flip ? -1 : 1},1)`;
      if (shadow) shadow.style.opacity = '.9';
      return;
    }

    const seconds = (now - t0) / 1000;
    const em = P.presets.emotions[emotion] || P.presets.emotions.neutral;
    const loop = P.presets.idle[em.idle || idleName] || P.presets.idle.breathing;
    const gain = amp * em.gain;

    let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1;
    if (gain > 0) {
      const d = loop(seconds, gain);
      tx += d.tx || 0; ty += d.ty || 0; rot += d.rot || 0;
      if (d.sx) sx *= d.sx; if (d.sy) sy *= d.sy;
    }
    for (let i = overlays.length - 1; i >= 0; i--) {
      const o = overlays[i];
      const p = Math.min(1, (now - o.start) / o.ms);
      const d = o.fn(p, Math.max(0.4, gain) * o.gain, o.opt) || {};
      tx += d.tx || 0; ty += d.ty || 0; rot += d.rot || 0;
      if (d.sx) sx *= d.sx; if (d.sy) sy *= d.sy;
      if (p >= 1) overlays.splice(i, 1);
    }

    motion.style.transform =
      `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) rotate(${rot.toFixed(3)}deg) ` +
      `scale(${(sx * (flip ? -1 : 1)).toFixed(4)},${sy.toFixed(4)})`;

    if (shadow) {
      const lift = Math.min(1, Math.max(0, -ty / 34));
      const s = 1 - lift * 0.34;
      shadow.style.transform = `translate(-50%,0) scale(${s.toFixed(3)},${s.toFixed(3)})`;
      shadow.style.opacity = (0.9 - lift * 0.55).toFixed(3);
    }
  }

  return { mount, setImage, setHeight, config, play, start, stop };
})();
