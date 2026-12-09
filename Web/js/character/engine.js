/* The character engine.

   One requestAnimationFrame loop composes a single transform per frame from
   three sources:

     1. an idle layer   – continuous, chosen by emotional state
     2. overlay layers  – finite one-shots (bounce, jump, slide…)
     3. a pose          – a held offset, e.g. leaning while talking

   Because everything collapses into one transform on one composited element,
   cost is a couple of hundred microseconds per frame and the GPU does the rest.
   No per-frame image processing ever happens. */
window.P = window.P || {};

P.engine = (function () {

  const el = {};
  let charURL = null;
  let aspect = 1;                 // width / height of the trimmed artwork
  let heightPt = 140;

  let enabled = true;
  let intensityName = 'low';
  let amp = P.presets.intensity.low;
  let idleName = 'breathing';
  let emotion = 'neutral';
  let flip = false;

  const overlays = [];            // {name, start, ms, fn, gain, opt, then}
  let pose = null;                // {tx,ty,rot,sx,sy,op} held until cleared
  let poseProvider = null;        // per-frame dynamic pose (the physics layer)
  let lastFrameAt = 0;

  let rafID = null;
  let t0 = 0;
  let lastRender = 0;
  let targetFps = 60;
  let running = false;

  // Performance governor
  const frameTimes = [];
  let degraded = false;
  let goodStreak = 0;

  // Ambient micro-life
  let nextBlink = 0;
  let nextNod = 0;

  let stage = { w: 480, h: 420, anchorX: 240, anchorY: 380, charW: 140, charH: 140 };

  /* ------------------------------------------------------------------ mount */

  function mount(nodes) {
    Object.assign(el, nodes);
    el.char.addEventListener('load', onCharLoad);
    el.char.addEventListener('error', onCharError);
    applyAnimSettings();
    start();
  }

  /* -------------------------------------------------------------- character */

  async function setCharacter(url, knownAspect) {
    charURL = url;
    if (knownAspect) aspect = knownAspect;
    if (!url) { document.body.classList.add('no-character'); return false; }
    return new Promise((resolve) => {
      const done = (ok) => resolve(ok);
      el.char.onload = () => { onCharLoad(); done(true); };
      el.char.onerror = () => { onCharError(); done(false); };
      el.char.src = url;
    });
  }

  function onCharLoad() {
    document.body.classList.remove('no-character');
    if (el.char.naturalWidth && el.char.naturalHeight) {
      aspect = el.char.naturalWidth / el.char.naturalHeight;
    }
    applySize();
  }

  function onCharError() {
    // The file is gone (deleted or moved behind our back). Show the placeholder
    // rather than a broken image, and never lose any other state over it.
    document.body.classList.add('no-character');
    console.warn('[engine] character image unavailable:', charURL);
    P.events.emit('CHARACTER_MISSING', {});
  }

  function setSize(h) {
    heightPt = P.util.clamp(Number(h) || 140, 48, 320);
    applySize();
  }

  function applySize() {
    el.char.style.height = heightPt + 'px';
    const w = Math.round(heightPt * aspect);
    if (el.shadow) {
      el.shadow.style.width = Math.round(w * 0.82) + 'px';
      el.shadow.style.height = Math.max(7, Math.round(heightPt * 0.09)) + 'px';
    }
    // Let the shell resize the stage and re-derive the click-through geometry.
    Bridge.call('pet.setSize', { height: heightPt, width: w }).catch(() => {});
    if (P.hits) P.hits.refresh();
  }

  function currentWidth() { return Math.round(heightPt * aspect); }

  /* ------------------------------------------------------------------ stage */

  function setStage(s) {
    stage = Object.assign(stage, s);
    el.anchor.style.transform = `translate3d(${stage.anchorX}px, ${stage.anchorY}px, 0)`;
    if (P.hits) P.hits.refresh();
    P.events.emit('STAGE_CHANGED', stage);
  }

  function getStage() { return stage; }

  /** Character box in window CSS coordinates (top-left origin). */
  function charRect() {
    const w = currentWidth();
    return { x: stage.anchorX - w / 2, y: stage.anchorY - heightPt, w: w, h: heightPt };
  }

  /* ----------------------------------------------------------- preferences */

  function applyAnimSettings() {
    const a = P.store && P.store.anim ? P.store.anim() : null;
    if (!a) return;
    enabled = a.enabled !== false;
    setIntensity(a.intensity || 'low');
    idleName = P.presets.idle[a.idle] ? a.idle : 'breathing';
    flip = !!a.flip;
    const prefs = P.store.prefs();
    document.body.classList.toggle('no-shadow', prefs.showShadow === false);
    if (!enabled) { renderStatic(); }
    else { start(); }
  }

  function setIntensity(name) {
    intensityName = P.presets.intensity[name] != null ? name : 'low';
    amp = P.presets.intensity[intensityName];
  }

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) renderStatic(); else start();
  }

  function setIdlePreset(name) { if (P.presets.idle[name]) idleName = name; }

  function setEmotion(name) {
    if (!P.presets.emotions[name]) return;
    if (emotion === name) return;
    emotion = name;
    // Give the loop a reason to run again if it had gone quiet.
    start();
    P.events.emit('EMOTION_CHANGED', { emotion: name });
  }

  function getEmotion() { return emotion; }

  /* -------------------------------------------------------------- one-shots */

  /**
   * @param name  key in P.presets.oneshot
   * @param opt   { gain, dir, then }
   */
  function play(name, opt) {
    const def = P.presets.oneshot[name];
    if (!def) { console.warn('[engine] unknown animation', name); return Promise.resolve(); }
    if (!enabled) { if (opt && opt.then) opt.then(); return Promise.resolve(); }

    return new Promise((resolve) => {
      overlays.push({
        name,
        start: performance.now(),
        ms: def.ms,
        fn: def.fn,
        gain: (opt && opt.gain) || 1,
        opt: opt || {},
        then: () => { if (opt && opt.then) opt.then(); resolve(); }
      });
      start();
    });
  }

  /** Play a sequence, resolving when the last one finishes. */
  async function sequence(list) {
    for (const step of list) {
      if (typeof step === 'string') await play(step);
      else await play(step.name, step);
    }
  }

  function setPose(p) { pose = p; start(); }
  function clearPose() { pose = null; start(); }

  /** Register a function called once per rendered frame with the elapsed dt in
      seconds, returning a transform delta (or null when it has nothing to add). */
  function setPoseProvider(fn) { poseProvider = fn; start(); }

  function isBusy() { return overlays.length > 0; }

  /* ----------------------------------------------------------------- loop */

  function start() {
    if (!running) { running = true; t0 = t0 || performance.now(); rafID = requestAnimationFrame(frame); }
  }

  function stop() {
    running = false;
    if (rafID) cancelAnimationFrame(rafID);
    rafID = null;
  }

  /** Decide how hard we should be working right now. */
  function desiredFps() {
    if (!enabled) return 0;
    // Physics must run at full rate or a drag feels laggy and a bounce reads
    // as a stutter. This is the one case worth the frames.
    if (poseProvider && P.physics && P.physics.isSettling()) return 60;
    if (overlays.length) return degraded ? 40 : 60;
    switch (emotion) {
      case 'dormant': return 12;
      case 'sleepy':  return 20;
      default:        return degraded ? 30 : 45;   // idle breathing needs no more
    }
  }

  function frame(now) {
    if (!running) return;
    rafID = requestAnimationFrame(frame);

    targetFps = desiredFps();
    if (targetFps <= 0) { renderStatic(); stop(); return; }

    const minGap = 1000 / targetFps - 1.5;
    if (now - lastRender < minGap) return;

    // Rolling frame-cost measurement -> back off if the machine is busy.
    if (lastRender) {
      frameTimes.push(now - lastRender);
      if (frameTimes.length > 45) frameTimes.shift();
      if (frameTimes.length === 45) {
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        const expected = 1000 / targetFps;
        if (avg > expected * 1.9) {
          if (!degraded) { degraded = true; console.log('[engine] reducing animation rate under load'); }
          goodStreak = 0;
        } else if (degraded) {
          if (++goodStreak > 8) { degraded = false; goodStreak = 0; }
        }
      }
    }
    lastRender = now;

    const seconds = (now - t0) / 1000;
    const dt = lastFrameAt ? (now - lastFrameAt) / 1000 : 1 / 60;
    lastFrameAt = now;
    render(seconds, now, dt);
  }

  function render(seconds, now, dt) {
    // 1. idle layer
    const em = P.presets.emotions[emotion] || P.presets.emotions.neutral;
    const loopName = em.idle || idleName;
    const loop = P.presets.idle[loopName] || P.presets.idle.breathing;
    const gain = amp * em.gain;

    let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, op = 1;

    if (gain > 0) {
      const d = loop(seconds, gain);
      tx += d.tx || 0; ty += d.ty || 0; rot += d.rot || 0;
      if (d.sx) sx *= d.sx;
      if (d.sy) sy *= d.sy;
      if (d.op != null) op *= d.op;
    }

    // 2. ambient micro-life (blink / nod) — only while genuinely idle
    ambient(seconds);

    // 3. overlays
    for (let i = overlays.length - 1; i >= 0; i--) {
      const o = overlays[i];
      const p = P.util.clamp((now - o.start) / o.ms, 0, 1);
      const d = o.fn(p, Math.max(0.35, gain) * o.gain, o.opt) || {};
      tx += d.tx || 0; ty += d.ty || 0; rot += d.rot || 0;
      if (d.sx) sx *= d.sx;
      if (d.sy) sy *= d.sy;
      if (d.op != null) op *= d.op;
      if (p >= 1) { overlays.splice(i, 1); try { o.then(); } catch (e) { console.error(e); } }
    }

    // 4. physics (drag inertia, wobble, impact squash)
    if (poseProvider) {
      const d = poseProvider(dt == null ? 1 / 60 : dt);
      if (d) {
        tx += d.tx || 0; ty += d.ty || 0; rot += d.rot || 0;
        if (d.sx) sx *= d.sx;
        if (d.sy) sy *= d.sy;
      }
    }

    // 5. held pose
    if (pose) {
      tx += pose.tx || 0; ty += pose.ty || 0; rot += pose.rot || 0;
      if (pose.sx) sx *= pose.sx;
      if (pose.sy) sy *= pose.sy;
      if (pose.op != null) op *= pose.op;
    }

    write(tx, ty, rot, sx, sy, op);

    // If nothing is animating and the idle amplitude is zero, park the loop.
    const physicsQuiet = !P.physics || !P.physics.isSettling();
    if (!overlays.length && !pose && gain === 0 && physicsQuiet) { renderStatic(); stop(); }
  }

  function write(tx, ty, rot, sx, sy, op) {
    const fx = flip ? -1 : 1;
    el.motion.style.transform =
      `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) ` +
      `rotate(${rot.toFixed(3)}deg) ` +
      `scale(${(sx * fx).toFixed(4)}, ${sy.toFixed(4)})`;
    if (op !== 1) el.motion.style.opacity = op.toFixed(3);
    else if (el.motion.style.opacity !== '') el.motion.style.opacity = '';

    if (el.shadow && !document.body.classList.contains('no-shadow')) {
      // The shadow tightens and fades as the character rises — cheap, and it
      // sells the weight of every bounce.
      const lift = P.util.clamp(-ty / 34, 0, 1);
      const s = 1 - lift * 0.34;
      el.shadow.style.transform = `translate(-50%, 0) scale(${(s * sx).toFixed(3)}, ${s.toFixed(3)})`;
      el.shadow.style.opacity = (0.9 - lift * 0.55).toFixed(3);
    }
  }

  function renderStatic() {
    el.motion.style.transform = 'translate3d(0,0,0) rotate(0deg) scale(' + (flip ? -1 : 1) + ',1)';
    el.motion.style.opacity = '';
    if (el.shadow) {
      el.shadow.style.transform = 'translate(-50%, 0) scale(1,1)';
      el.shadow.style.opacity = '0.9';
    }
  }

  /** Occasional tiny gestures. This is most of what makes a flat PNG read as
      alive, so it runs in every idle state except the deepest sleep. */
  function ambient(seconds) {
    if (!enabled || amp === 0 || overlays.length) return;
    if (emotion === 'dormant') return;

    if (seconds > nextBlink) {
      nextBlink = seconds + 3.5 + Math.random() * 6.5;
      if (nextBlink > 8) play('blink');       // skip the very first frame burst
    }
    if (seconds > nextNod) {
      nextNod = seconds + 16 + Math.random() * 26;
      const quiet = emotion === 'neutral' || emotion === 'curious';
      if (quiet && seconds > 12 && Math.random() < 0.65) play('nod', { gain: 0.7 });
    }
  }

  return {
    mount, setCharacter, setSize, setStage, getStage, charRect, currentWidth,
    applyAnimSettings, setIntensity, setEnabled, setIdlePreset,
    setEmotion, getEmotion, play, sequence, setPose, clearPose, setPoseProvider, isBusy,
    start, stop,
    get intensityName() { return intensityName; },
    get enabled() { return enabled; }
  };
})();
