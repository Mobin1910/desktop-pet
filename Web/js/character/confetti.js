/* A short confetti burst for Friday and payday.
   Runs on its own canvas, self-terminates, and never starts if animation is
   switched off. Deliberately small and quiet — a sprinkle, not a parade. */
window.P = window.P || {};

P.confetti = (function () {
  let canvas, ctx, parts = [], raf = null, endsAt = 0;
  const COLORS = ['#7dd3fc', '#fcd34d', '#86efac', '#fda4af', '#c4b5fd', '#fdba74'];

  function mount(c) {
    canvas = c;
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function burst(origin, opts) {
    if (!canvas || !P.engine.enabled) return;
    const o = opts || {};
    const count = o.count || 34;
    resize();
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const speed = 1.7 + Math.random() * 3.4;
      parts.push({
        x: origin.x + (Math.random() - 0.5) * 22,
        y: origin.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        w: 3 + Math.random() * 4,
        h: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.26,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        life: 0,
        max: 90 + Math.random() * 55
      });
    }
    endsAt = performance.now() + 2600;
    canvas.classList.add('on');
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life++;
      p.vy += 0.075;            // gravity
      p.vx *= 0.992;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      const alpha = P.util.clamp(1 - p.life / p.max, 0, 1);
      if (alpha <= 0 || p.y > canvas.clientHeight + 30) { parts.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (parts.length) { raf = requestAnimationFrame(tick); }
    else {
      raf = null;
      canvas.classList.remove('on');
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    }
  }

  return { mount, burst };
})();
