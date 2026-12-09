/* The play layer: petting, treats, emoji reactions and the drop-impact response.

   Design rule that matters here: there is no hunger, no decay, no streak and no
   meter. Feeding and petting are pure delight you can ignore forever without
   the pet ever being worse off. A companion that can be neglected is a companion
   that can't generate guilt — which is the whole point of this product. */
window.P = window.P || {};

P.play = (function () {
  const U = P.util;
  let fx = null;

  /* -------------------------------------------------------------- emoji fx */

  const REACTIONS = {
    love:    ['❤️', '💖', '💕', '🥰', '✨'],
    happy:   ['😊', '😄', '⭐️', '✨', '🎵'],
    content: ['😌', '💫', '☺️'],
    hurt:    ['😖', '💥', '😵', '🥴'],
    sad:     ['😢', '🥺', '💧'],
    dislike: ['😝', '🙃', '💨'],
    sleepy:  ['💤', '😴'],
    treat:   ['😋', '🤤', '😍']
  };

  function mount(node) { fx = node; }

  /**
   * Float a few emoji up from the character.
   * @param kind  key in REACTIONS, or an array of glyphs
   * @param count how many
   */
  function burst(kind, count) {
    if (!fx || !P.engine.enabled) return;
    const pool = Array.isArray(kind) ? kind : (REACTIONS[kind] || REACTIONS.happy);
    const c = P.engine.charRect();
    const n = count || 3;

    for (let i = 0; i < n; i++) {
      const span = document.createElement('span');
      span.className = 'fx-emoji';
      span.textContent = U.pick(pool);

      const originX = c.x + c.w / 2 + (Math.random() - 0.5) * c.w * 0.6;
      const originY = c.y + c.h * (0.18 + Math.random() * 0.25);
      span.style.left = originX.toFixed(1) + 'px';
      span.style.top = originY.toFixed(1) + 'px';
      span.style.fontSize = (15 + Math.random() * 9).toFixed(1) + 'px';
      fx.appendChild(span);

      const driftX = (Math.random() - 0.5) * 46;
      const rise = 54 + Math.random() * 38;
      const rot = (Math.random() - 0.5) * 44;
      const delay = i * (70 + Math.random() * 60);

      const anim = span.animate([
        { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 0 },
        { transform: `translate(calc(-50% + ${driftX * 0.35}px), calc(-50% - ${rise * 0.35}px)) scale(1.12) rotate(${rot * 0.4}deg)`,
          opacity: 1, offset: 0.24 },
        { transform: `translate(calc(-50% + ${driftX}px), calc(-50% - ${rise}px)) scale(.86) rotate(${rot}deg)`,
          opacity: 0 }
      ], { duration: 1250 + Math.random() * 350, delay: delay, easing: 'cubic-bezier(.25,.7,.3,1)' });

      anim.onfinish = () => span.remove();
      // Belt and braces: never leak a node if the animation is interrupted.
      setTimeout(() => span.remove(), 2400 + delay);
    }
  }

  /* -------------------------------------------------------------- petting */

  let petStreak = 0;
  let petTimer = null;
  let lastPetAt = 0;

  /** A single click on the character. Delight only — never a task prompt. */
  function pet() {
    const now = Date.now();
    if (now - lastPetAt < 1600) petStreak++;
    else petStreak = 1;
    lastPetAt = now;

    P.governor.markSeen();
    P.app.holdMood(3400);
    P.engine.setEmotion('happy');
    P.physics.bump({ y: -110, rot: (Math.random() - 0.5) * 30 });

    if (petStreak >= 5) {
      // Thoroughly pleased.
      burst('love', 6);
      P.engine.play('excitedShake', { gain: 0.8 });
      if (petStreak === 5) speak(U.pick(['okay okay 😄', 'you’re very kind']), 1600);
    } else if (petStreak >= 3) {
      burst('love', 3);
      P.engine.play('happyHop', { gain: 0.9 });
    } else {
      burst(petStreak === 1 ? 'happy' : 'love', 2);
      P.engine.play('happyHop', { gain: 0.75 });
      if (petStreak === 1 && Math.random() < 0.35) speak(U.pick(PET_LINES), 1500);
    }

    clearTimeout(petTimer);
    petTimer = setTimeout(() => { petStreak = 0; P.app.settle(); }, 3200);
  }

  /* --------------------------------------------------------------- treats */

  /* Deliberately random and slightly silly. Nothing is "correct" food. */
  const TREATS = [
    { e: '🍎', n: 'apple' },      { e: '🍪', n: 'biscuit' },  { e: '🍕', n: 'pizza' },
    { e: '🐟', n: 'fish' },       { e: '☕️', n: 'coffee' },    { e: '🍰', n: 'cake' },
    { e: '🥕', n: 'carrot' },     { e: '🍓', n: 'strawberry' },{ e: '🧁', n: 'cupcake' },
    { e: '🍜', n: 'noodles' },    { e: '🍇', n: 'grapes' },    { e: '🥑', n: 'avocado' },
    { e: '🍯', n: 'honey' },      { e: '🌮', n: 'taco' },      { e: '🍩', n: 'doughnut' },
    { e: '🧊', n: 'ice cube' },   { e: '🥦', n: 'broccoli' },  { e: '🫐', n: 'blueberries' }
  ];

  function randomTreats(n) {
    const pool = TREATS.slice();
    const out = [];
    while (out.length < n && pool.length) out.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
    return out;
  }

  /** Right-click the pet: a little tray of random things to offer it. */
  function openTreatTray() {
    const treats = randomTreats(6);
    P.dialogs.present({
      title: 'Got anything for me?',
      body: null,
      html: '<div class="treat-tray">' + treats.map(t =>
        `<button class="treat" data-action="treat|${t.e}|${t.n}" title="${t.n}">${t.e}</button>`).join('') + '</div>',
      actions: [{ id: 'nothing', label: 'Nothing right now', variant: 'ghost' }],
      onDismiss: () => P.dialogs.retreat(null, 'neutral'),
      onAction: (id) => {
        if (id === 'nothing') { P.dialogs.retreat('nod', 'neutral'); return; }
        const parts = id.split('|');
        feed(parts[1], parts[2]);
      }
    }, { kind: 'treats', userInitiated: true, emotion: 'curious', skipAnnounce: true });
  }

  /** Offer one treat, then react — sometimes it's a hit, sometimes it isn't. */
  async function feed(glyph, name) {
    P.bubble.close();

    // The treat travels from the bubble down into the character.
    flyToMouth(glyph);
    await wait(420);

    P.engine.play('chomp', { gain: 1 });
    P.physics.bump({ y: 46, rot: (Math.random() - 0.5) * 10 });
    await wait(340);

    P.app.holdMood(2800);
    const roll = Math.random();
    if (roll < 0.62) {
      P.engine.setEmotion('happy');
      burst('love', 4);
      P.engine.play('happyHop', { gain: 1 });
      speak(P.voice.treatLine('love', name), 1900);
    } else if (roll < 0.88) {
      P.engine.setEmotion('happy');
      burst('treat', 3);
      P.engine.play('nod', { gain: 1 });
      speak(P.voice.treatLine('ok', name), 1700);
    } else {
      P.engine.setEmotion('neutral');
      burst('dislike', 3);
      P.engine.play('wiggle', { gain: 1.1 });
      P.physics.bump({ x: 60, rot: -22 });
      speak(P.voice.treatLine('no', name), 1900);
    }

    setTimeout(() => P.app.settle(), 2400);
  }

  function flyToMouth(glyph) {
    if (!fx) return;
    const c = P.engine.charRect();
    const span = document.createElement('span');
    span.className = 'fx-emoji treat-fly';
    span.textContent = glyph;
    span.style.left = (c.x + c.w / 2) + 'px';
    span.style.top = (c.y - 46) + 'px';
    span.style.fontSize = '26px';
    fx.appendChild(span);

    const anim = span.animate([
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(-50%, ${c.h * 0.42}px) scale(.55)`, opacity: 1, offset: 0.8 },
      { transform: `translate(-50%, ${c.h * 0.45}px) scale(.1)`, opacity: 0 }
    ], { duration: 520, easing: 'cubic-bezier(.4,.1,.7,1)' });
    anim.onfinish = () => span.remove();
    setTimeout(() => span.remove(), 1200);
  }

  /* ---------------------------------------------------------- drop impact */

  /**
   * Called by the drag handler when the pet is released while falling.
   * @param strength 0..1
   */
  async function impact(strength) {
    const hard = strength > 0.5;
    P.app.holdMood(hard ? 5400 : 3200);

    P.engine.setEmotion('hurt');
    P.engine.play('impact', { gain: 0.7 + strength * 0.9 });
    burst('hurt', hard ? 4 : 2);

    await wait(hard ? 240 : 180);
    if (hard) burst('sad', 2);

    // A short acknowledgement in whatever voice is selected — then it forgives
    // you and carries on. Same event, six very different reactions.
    speak(P.voice.owLine(hard), hard ? 2300 : 1500);

    P.engine.setEmotion('sad');
    setTimeout(() => {
      if (P.machine.isEngaged()) return;
      P.engine.setEmotion('neutral');
      P.engine.play('nod', { gain: 0.6 });
      P.app.settle();
    }, hard ? 5200 : 3000);
  }

  /* -------------------------------------------------------- tiny utterance */

  /** A bubble with no buttons that fades on its own. Not an interruption. */
  function speak(text, ms) {
    if (P.bubble.isOpen() && P.machine.is(P.machine.S.INTERACTING)) return;
    P.dialogs.present({
      title: text,
      // Callers pass a hint, but the user's dwell setting wins — a one-liner
      // that vanishes before it is read may as well not have been said.
      autoDismissMs: Math.max(P.dialogs.dwellMs(), ms || 0),
      tailHidden: false,
      onAutoDismiss: () => {
        if (P.physics.isHeld()) { P.bubble.close(); return; }
        P.dialogs.retreat(null, P.engine.getEmotion());
      }
    }, { kind: 'chatter', userInitiated: true, skipAnnounce: true, emotion: P.engine.getEmotion() });
  }

  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  return { mount, burst, pet, openTreatTray, feed, impact, speak, REACTIONS, TREATS };
})();
