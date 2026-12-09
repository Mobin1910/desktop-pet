/* Recently used characters.

   Deliberately not a collection manager: an ordered list of at most five, most
   recent first, where entry 0 is the active pet. Switching reorders rather than
   just selecting, so "oldest" always means least recently used.

   Pure functions over the state object — no bridge calls, no DOM, no files —
   so the rules are testable on their own. Callers persist the state and ask the
   shell to prune image files afterwards. */
window.P = window.P || {};

P.pets = (function () {

  const MAX = 5;

  /* A personality may ship with its own face. Selecting the tone swaps the
     character to it; switching away puts the previous one back. */
  const TONE_CHARACTER = { nirmala: 'nirmala' };

  /** The built-in character id a tone wants, or null. */
  function builtinIdFor(toneKey) {
    const name = TONE_CHARACTER[toneKey];
    return name ? 'builtin-' + name : null;
  }

  const isBuiltin = (id) => typeof id === 'string' && id.indexOf('builtin-') === 0;

  function list(state) {
    const arr = state && Array.isArray(state.recentPets) ? state.recentPets : [];
    return arr.filter(p => p && p.id);
  }

  const activeId = (state) => (state && state.character ? state.character.id : null) || null;

  /** FNV-1a over the image data. Cheap, runs once per upload, good enough to
      recognise the same PNG being dropped in again. */
  function hashOf(dataURL) {
    const s = String(dataURL || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8) + ':' + s.length;
  }

  /** Is this image already in the history? Returns the entry or null. */
  function findByHash(state, hash) {
    if (!hash) return null;
    return list(state).find(p => p.hash === hash) || null;
  }

  /**
   * Record a newly uploaded character and make it active.
   *
   * @param state  the app state (mutated)
   * @param entry  { id, aspect, hash, name }
   * @returns { dropped: string[] }  ids no longer in the history
   */
  function remember(state, entry) {
    const arr = list(state).filter(p => p.id !== entry.id);
    arr.unshift({
      id: entry.id,
      aspect: entry.aspect || 1,
      hash: entry.hash || null,
      name: entry.name || null,
      addedAt: entry.addedAt || Date.now()
    });

    const kept = arr.slice(0, MAX);
    const dropped = arr.slice(MAX).map(p => p.id);
    state.recentPets = kept;
    setActive(state, entry.id, entry.aspect);
    return { dropped: dropped };
  }

  /**
   * Switch to a character already in the history. Moves it to the front, since
   * this is a most-recently-*used* list.
   * @returns true if the switch happened
   */
  function activate(state, id) {
    const arr = list(state);
    const i = arr.findIndex(p => p.id === id);
    if (i === -1) return false;
    const entry = arr[i];
    arr.splice(i, 1);
    arr.unshift(entry);
    state.recentPets = arr.slice(0, MAX);
    setActive(state, entry.id, entry.aspect);
    return true;
  }

  /**
   * Drop one from the history.
   * If it was the active pet, the next most recent takes over.
   * @returns { removed: bool, nextId: string|null }
   */
  function remove(state, id) {
    const arr = list(state);
    const i = arr.findIndex(p => p.id === id);
    if (i === -1) return { removed: false, nextId: activeId(state) };

    const wasActive = activeId(state) === id;
    arr.splice(i, 1);
    state.recentPets = arr;

    if (!wasActive) return { removed: true, nextId: activeId(state) };

    if (arr.length) {
      setActive(state, arr[0].id, arr[0].aspect);
      return { removed: true, nextId: arr[0].id };
    }
    // Nothing left — clear the character and let the UI offer an upload.
    state.character.id = null;
    state.character.aspect = 1;
    state.character.version = (Number(state.character.version) || 1) + 1;
    return { removed: true, nextId: null };
  }

  /** Point `character` at an entry, bumping the version so the image reloads. */
  function setActive(state, id, aspect) {
    state.character = state.character || {};
    const prev = state.character.id;
    if (prev && prev !== id) state.character.previousId = prev;
    state.character.id = id;
    if (aspect) state.character.aspect = aspect;
    // The renderer keys its image URL on id+version, so this is what makes a
    // switch take effect immediately without a restart.
    state.character.version = (Number(state.character.version) || 1) + 1;
  }

  /**
   * Bring the history in line with reality on load: make sure the active pet is
   * present and first. Handles a state file written before this feature existed.
   */
  function reconcile(state) {
    const arr = list(state);
    const id = activeId(state);
    if (!id) { state.recentPets = arr.slice(0, MAX); return state.recentPets; }

    const i = arr.findIndex(p => p.id === id);
    if (i > 0) {
      const [entry] = arr.splice(i, 1);
      arr.unshift(entry);
    } else if (i === -1) {
      arr.unshift({
        id: id,
        aspect: state.character.aspect || 1,
        hash: null,
        name: state.character.displayName || null,
        addedAt: Date.now()
      });
    }
    state.recentPets = arr.slice(0, MAX);
    return state.recentPets;
  }

  /** Every id worth keeping on disk. */
  const keepIds = (state) => {
    const ids = list(state).map(p => p.id);
    const a = activeId(state);
    if (a && ids.indexOf(a) === -1) ids.push(a);
    return ids;
  };

  return { MAX, list, activeId, hashOf, findByHash, remember, activate, remove,
           reconcile, keepIds, builtinIdFor, isBuiltin, TONE_CHARACTER };
})();
