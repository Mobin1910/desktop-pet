/* Boots whichever route the shell asked for, and owns saving. */
window.P = window.P || {};

(function () {
  let state = null;
  let launchAtLogin = false;
  let settingsReady = false;
  let savedTimer = null;
  let booted = false;

  /* Mirror of the pet's rule: this window owns the character, preferences,
     wellbeing list and the onboarded flag, and writes nothing else. */
  async function save(extra) {
    const patch = {
      character: state.character,
      recentPets: state.recentPets || [],
      preferences: state.preferences,
      wellbeing: state.wellbeing,
      onboarded: !!state.onboarded
    };
    if (extra) Object.assign(patch, extra);
    await Bridge.call('state.patch', { patch });
    const el = document.getElementById('saved');
    if (el) {
      el.classList.add('on');
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => el.classList.remove('on'), 1200);
    }
  }

  async function start() {
    if (booted) return;
    booted = true;

    const bootstrap = await Bridge.call('shell.ready');
    state = bootstrap.state;
    if (!Array.isArray(state.recentPets)) state.recentPets = [];
    P.pets.reconcile(state);
    launchAtLogin = !!bootstrap.launchAtLogin;

    document.getElementById('close-ui').onclick = () => Bridge.call('ui.close');
    document.getElementById('quit-app').onclick = () => Bridge.call('shell.quit');

    Bridge.on('route', (p) => setRoute(p.route));
    Bridge.on('state:changed', (p) => {
      state = p.state;
      if (settingsReady && document.body.dataset.route === 'settings') P.settings.setState(state);
    });

    // Never let a stray drop navigate the whole window to a file:// URL.
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      if (document.body.dataset.route !== 'settings') return;
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      const drop = document.getElementById('replace-drop');
      if (!drop) return;
      P.settings.showPane('pet');
      drop.dispatchEvent(new DragEvent('drop', { dataTransfer: e.dataTransfer, bubbles: false }));
    });

    setRoute(bootstrap.route || 'settings');
  }

  /* Pause / busy live in runtime, which the pet also writes. Send just the two
     keys we actually changed so nothing else in runtime is disturbed. */
  function saveRuntime(keys) {
    return save({ runtime: keys });
  }

  function setRoute(route) {
    document.body.dataset.route = route;

    if (route === 'onboarding') {
      P.onboarding.init({ onDone: finishOnboarding });
    } else if (!settingsReady) {
      settingsReady = true;
      P.settings.init({ state, launchAtLogin, save, saveRuntime });
      // The settings window has no character stage of its own; the preview
      // module only drives the "Try" buttons, which fire on the real pet.
      P.preview.mount({ img: null, motion: null, shadow: null });
    } else {
      P.settings.setState(state);
    }

    Bridge.call('ui.resize', route === 'onboarding' ? { w: 720, h: 620 } : { w: 780, h: 720 });
  }

  async function finishOnboarding(answers) {
    // The character image is persisted first — it is the thing the user chose,
    // and everything else is recoverable if this step fails.
    if (answers.pending) {
      const saved = await Bridge.call('character.save', { png: answers.pending.dataURL });
      state.character.displayName = 'Buddy';
      if (!state.character.size) state.character.size = 140;
      // Seed the recent-pets history with the very first character.
      P.pets.remember(state, {
        id: saved.id,
        aspect: answers.pending.aspect,
        hash: P.pets.hashOf(answers.pending.dataURL)
      });
    }

    state.preferences.userName = answers.userName || '';
    state.preferences.dayEndTime = answers.dayEnd;
    state.preferences.checkInFrequencyMinutes = answers.freq;
    state.preferences.morningCheckinEnabled = true;

    for (const r of state.wellbeing || []) {
      if (r.type === 'water') r.enabled = !!answers.water;
      if (r.type === 'movement') r.enabled = !!answers.move;
    }

    state.onboarded = true;
    await save();
    await Bridge.call('ui.finishOnboarding');
  }

  document.addEventListener('DOMContentLoaded', start);
  if (document.readyState !== 'loading') start();
})();
