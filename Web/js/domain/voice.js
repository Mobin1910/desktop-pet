/* The pet's voice — selection logic only. All copy lives in tones.js.
   This module decides *which* line to reach for and how it is phrased; it never
   contains a line of dialogue itself.

   Two things make it more than a random string picker:

   ESCALATION. A reminder has a stage derived from how many times it has gone
   unanswered. Stage 0 is a short gentle ask ("Water?"), often with no second
   line at all. Stage 1 is the cheekier, more observational repeat. Stage 2 lets
   go entirely. The same event therefore reads differently the third time.

   NAME DISCIPLINE. The name is reserved for moments where it lands — greetings,
   the sign-off, end of day, Friday, payday — plus an occasional reminder. Every
   line carrying a name reads as a mail merge, not as familiarity.

   SHAPE TOLERANCE. Personalities may define a slot as a string, an array, a
   function, or a function returning an array. `resolve()` handles all of them,
   so newer spec-shaped tones and the older function-shaped ones coexist without
   either being rewritten. */
window.P = window.P || {};

P.voice = (function () {
  const U = P.util;
  const lastPick = {};

  const TONES = P.tones.TONES;
  const ORDER = P.tones.ORDER;
  const ASK = P.tones.ASK;

  const SLOTS_OF_DAY = ['morning', 'afternoon', 'evening'];

  /* ------------------------------------------------------------------ basics */

  /** The user's name, if they gave us one. */
  function name() {
    const n = P.store && P.store.prefs ? P.store.prefs().userName : '';
    const clean = String(n || '').trim().slice(0, 24);
    return clean.length ? clean : null;
  }

  function toneKey() {
    const t = P.store && P.store.prefs ? P.store.prefs().tone : 'warm';
    return TONES[t] ? t : 'warm';
  }

  function tone() { return TONES[toneKey()]; }

  function list() {
    return ORDER.map(k => ({
      key: k, label: TONES[k].label, blurb: TONES[k].blurb,
      satirical: !!TONES[k].satirical
    }));
  }

  /* --------------------------------------------------------------- resolving */

  /**
   * Collapse a slot of any supported shape down to a finished string.
   *
   *   'Nice.'                       -> 'Nice.'
   *   ['Nice.', 'Got it.']          -> one of them
   *   (m) => `Back in ${m}.`        -> called with args
   *   (m) => ['a', 'b']             -> called, then one picked
   *   ['{n}, water?']               -> picked, then {n} substituted
   *
   * @param slot   the raw value from tones.js
   * @param opts   { args: [], who: name|null, key: rotationKey }
   */
  function resolve(slot, opts) {
    const o = opts || {};
    let out = slot;

    // Unwrap at most a few layers — enough for fn -> array -> string.
    for (let i = 0; i < 4; i++) {
      if (Array.isArray(out)) {
        if (!out.length) return '';
        out = o.key ? rotate(o.key, out) : U.pick(out);
        continue;
      }
      if (typeof out === 'function') { out = out.apply(null, o.args || []); continue; }
      break;
    }

    let s = out == null ? '' : String(out);
    if (s.indexOf('{n}') !== -1) {
      // A {n} template is only ever selected when a name exists, but tidy up
      // gracefully rather than printing a placeholder if that ever changes.
      s = o.who ? s.replace(/\{n\}/g, o.who) : s.replace(/,?\s*\{n\}/g, '');
    }
    return tidy(s);
  }

  /** Repair the punctuation a removed name can leave behind. */
  function tidy(s) {
    return String(s)
      .replace(/\s+([,.!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /** Pick from a pool without repeating the previous choice for that key. */
  function rotate(key, pool) {
    if (pool.length === 1) return pool[0];
    let i;
    do { i = Math.floor(Math.random() * pool.length); } while (i === lastPick[key] && pool.length > 1);
    lastPick[key] = i;
    return pool[i];
  }

  function cap(s) { return String(s).charAt(0).toUpperCase() + String(s).slice(1); }

  /* ------------------------------------------------------------ elapsed time */

  function elapsedPhrase(mins) {
    if (mins == null || mins < 12) return 'a little while';
    if (mins < 40) return `about ${Math.max(15, Math.round(mins / 5) * 5)} minutes`;
    if (mins < 80) return 'about an hour';
    if (mins < 105) return 'about an hour and a half';
    if (mins < 170) return 'a couple of hours';
    if (mins < 260) return 'a few hours';
    return 'most of the day';
  }

  /* -------------------------------------------------------------- escalation */

  const STAGE = { GENTLE: 0, CHEEKY: 1, LETTING_GO: 2 };

  /**
   * How insistent should this reminder be?
   * Driven by the unanswered streak the reminder engine already tracks.
   */
  function reminderStage(ignoreStreak) {
    const n = Number(ignoreStreak) || 0;
    if (n >= 3) return STAGE.LETTING_GO;
    if (n >= 1) return STAGE.CHEEKY;
    return STAGE.GENTLE;
  }

  /* --------------------------------------------------------------- reminders */

  /**
   * @param reminder  the wellbeing reminder
   * @param opts      { stage, elapsedMinutes, night, name, toneKey }
   * @returns { title, body, stage }
   */
  function reminderLine(reminder, opts) {
    const o = opts || {};
    const T = o.toneKey && TONES[o.toneKey] ? TONES[o.toneKey] : tone();
    const key = o.toneKey || toneKey();
    const type = ASK[reminder.type] ? reminder.type : 'custom';
    const ask = ASK[type];
    const who = o.name !== undefined ? o.name : name();
    const stage = o.stage == null ? STAGE.GENTLE : o.stage;
    const e = elapsedPhrase(o.elapsedMinutes);

    /* Letting go: one short line, no ask, no pressure. */
    if (stage === STAGE.LETTING_GO) {
      return {
        stage: stage,
        title: resolve(T.backingOff, { args: [ask], who: who, key: key + ':backoff' }),
        body: resolve(T.backingOffTag, { key: key + ':backofftag' })
      };
    }

    const pool = T.reminders && T.reminders[type] ? T.reminders[type] : null;
    let title;

    if (type === 'custom') {
      // A custom reminder is the user's own wording; lead with it verbatim.
      title = `${reminder.title}${reminder.emoji ? ' ' + reminder.emoji : ''}?`;
    } else if (pool) {
      // The name lands occasionally, and only where a named pool exists.
      const useName = who && pool.named && pool.named.length && Math.random() < 0.25;
      if (useName) {
        title = resolve(pool.named, { who: who, key: key + ':' + type + ':named' });
      } else {
        const wanted = stage === STAGE.GENTLE ? pool.short : pool.long;
        title = resolve(wanted && wanted.length ? wanted : (pool.short || pool.long),
                        { who: who, key: key + ':' + type + ':' + stage });
      }
    } else {
      // Older tones, and any type without a pool, use the shared frames.
      title = who && Math.random() < 0.25 && T.frameNamed
        ? resolve(T.frameNamed, { args: [e, ask, who], who: who })
        : resolve(T.frames, { args: [e, ask], who: who, key: key + ':frames' });
    }

    /* Quietness is part of the personality: a first, gentle ask usually stands
       on its own. The tag returns as the pet becomes more talkative. */
    let body = null;
    if (o.night) {
      body = 'Then maybe call it a night?';
    } else if (stage === STAGE.CHEEKY || Math.random() < 0.35) {
      const tags = (pool && pool.tags && pool.tags.length) ? pool.tags : T.tags;
      body = resolve(tags, { key: key + ':' + type + ':tags' });
    }

    return { stage: stage, title: title, body: body };
  }

  /* ------------------------------------------------------- answering a nudge */

  const doneLine  = () => resolve(tone().done,  { key: toneKey() + ':done' });
  const laterLine = (m) => resolve(tone().later, { args: [m], key: toneKey() + ':later' });
  const skipLine  = () => resolve(tone().skip,  { key: toneKey() + ':skip' });

  /* ------------------------------------------------------------------- play */

  function petLine(streak) {
    const T = tone();
    const who = name();
    if (streak >= 5) return resolve(T.petMore, { key: toneKey() + ':petmore' });
    if (who && T.petNamed && Math.random() < 0.4) {
      return resolve(T.petNamed, { args: [who], who: who, key: toneKey() + ':petnamed' });
    }
    return resolve(T.pet, { key: toneKey() + ':pet' });
  }

  function treatLine(kind, treat) {
    const T = tone();
    const slot = kind === 'love' ? T.treatLove : kind === 'ok' ? T.treatOk : T.treatNo;
    return resolve(slot, { args: [treat], key: toneKey() + ':treat:' + kind });
  }

  const owLine = (hard) =>
    resolve(hard ? tone().owHard : tone().ow, { key: toneKey() + ':ow:' + (hard ? 'h' : 's') });

  /* ---------------------------------------------------------------- headers */

  function slotOfDay(minutesOfDay) {
    if (minutesOfDay < 12 * 60) return 0;
    if (minutesOfDay < 17 * 60) return 1;
    return 2;
  }

  /** Handles both `greet: [m, a, e]` and `greet: { morning, afternoon, evening }`. */
  function timeSlot(slot, idx) {
    if (!slot) return null;
    if (Array.isArray(slot)) return slot[idx];
    return slot[SLOTS_OF_DAY[idx]];
  }

  /** Time-of-day greeting. A name moment, so it is used whenever we have one. */
  function greeting(minutesOfDay) {
    const T = tone();
    const idx = slotOfDay(minutesOfDay);
    const who = name();
    const named = who ? timeSlot(T.greetName, idx) : null;
    if (named) {
      return resolve(named, { args: [who], who: who, key: toneKey() + ':greetName:' + idx });
    }
    return resolve(timeSlot(T.greet, idx), { key: toneKey() + ':greet:' + idx });
  }

  /** The evening "that's enough for today" line. Also a name moment. */
  function signOff() {
    const T = tone();
    const who = name();
    if (!who) return resolve(T.eod, { key: toneKey() + ':eod' });
    return resolve(T.signOff, { args: [who], who: who, key: toneKey() + ':signoff' });
  }

  /** Periodic check-in. Leads with progress when there is some to lead with. */
  function checkinTitle(doneCount) {
    const T = tone();
    if (doneCount && T.checkinProgress && Math.random() < 0.55) {
      return resolve(T.checkinProgress, { args: [doneCount], key: toneKey() + ':checkinProg' });
    }
    return resolve(T.checkin, { args: [doneCount], key: toneKey() + ':checkin' });
  }

  const eodTitle = () => resolve(tone().eod, { key: toneKey() + ':eod' });

  /** Opening line when yesterday ended with nothing left over.
      Returns null for personalities that don't define one. */
  function freshStartLine() {
    const T = tone();
    if (!T.freshStart) return null;
    return resolve(T.freshStart, { args: [name()], who: name(),
                                   key: toneKey() + ':freshStart' });
  }

  /* Friday, payday and clearing the list are emotionally significant, so the
     name is welcome — but only sometimes, so it stays special. */
  function occasionallyNamed(slot, key) {
    const line = resolve(slot, { key: key });
    const who = name();
    if (!who || Math.random() > 0.4) return line;
    if (line.indexOf(who) !== -1) return line;
    // Some voices already address the user directly ("bete"). Adding their name
    // on top of that reads as two forms of address stacked up.
    const term = tone().addressTerm;
    if (term && new RegExp('\\b' + term + '\\b', 'i').test(line)) return line;
    return joinName(who, line);
  }

  /**
   * Put a name in front of a finished sentence without mangling it.
   *
   * The tone-level `address` patterns join with "—" or "," which is fine for
   * fragments but produces a capital letter mid-sentence on a complete one
   * ("Mobin — The money has landed."). Joining as its own sentence reads
   * naturally in both English and Hinglish.
   */
  function joinName(who, line) {
    const s = String(line);
    const startsSentence = /^[A-Z\u0900-\u097F]/.test(s);
    return tidy(startsSentence ? `${who}. ${s}` : tone().address(who, s));
  }

  const fridayTitle  = () => occasionallyNamed(tone().friday,  toneKey() + ':friday');
  const paydayTitle  = () => occasionallyNamed(tone().payday,  toneKey() + ':payday');
  const allDoneTitle = () => occasionallyNamed(tone().allDone, toneKey() + ':allDone');

  /** Retained from the previous contract; used by the celebration helpers. */
  function addressed(line, who) {
    const n = who === undefined ? name() : who;
    if (!n || !line) return line;
    if (String(line).indexOf(n) !== -1) return line;
    return tidy(tone().address(n, line));
  }

  /* ------------------------------------------------------------------ tests */

  /** Every line a personality can produce, for the tone tests. */
  function allLines(key) {
    const T = TONES[key] || TONES.warm;
    const out = [];
    const push = (v, args) => {
      if (v == null) return;
      if (Array.isArray(v)) { v.forEach(x => push(x, args)); return; }
      if (typeof v === 'function') { push(v.apply(null, args || ['about an hour', ASK.water, 'Sam']), args); return; }
      out.push(String(v));
    };

    for (const type of Object.keys(ASK)) {
      const ask = ASK[type];
      const pool = T.reminders && T.reminders[type];
      if (pool) { push(pool.short); push(pool.long); push(pool.named, ['Sam']); push(pool.tags); }
      push(T.frames, [ 'about an hour', ask ]);
      push(T.frameNamed, ['about an hour', ask, 'Sam']);
      push(T.backingOff, [ask]);
    }
    push(T.backingOffTag);
    push(T.tags);
    push(T.done);
    push(T.later, [15]);
    push(T.skip);
    push(T.pet);
    push(T.petNamed, ['Sam']);
    push(T.petMore);
    push(T.treatLove, ['pizza']); push(T.treatOk, ['pizza']); push(T.treatNo, ['broccoli']);
    push(T.ow); push(T.owHard);
    for (let i = 0; i < 3; i++) {
      push(timeSlot(T.greet, i));
      push(timeSlot(T.greetName, i), ['Sam']);
    }
    push(T.signOff, ['Sam']);
    push(T.checkin, [2]);
    push(T.checkinProgress, [2]);
    push(T.eod); push(T.friday); push(T.payday); push(T.allDone);
    return out.filter(Boolean);
  }

  /** Just the lines that ask for something, for the guilt/length tests. */
  function allReminderLines(key) {
    const T = TONES[key] || TONES.warm;
    const out = [];
    for (const type of Object.keys(ASK)) {
      if (type === 'custom') continue;
      const pool = T.reminders && T.reminders[type];
      if (pool) {
        (pool.short || []).forEach(l => out.push(String(l)));
        (pool.long || []).forEach(l => out.push(String(l)));
        (pool.named || []).forEach(l => out.push(String(l).replace(/\{n\}/g, 'Sam')));
      } else {
        (T.frames || []).forEach(f => out.push(f('about an hour', ASK[type])));
        if (T.frameNamed) out.push(T.frameNamed('about an hour', ASK[type], 'Sam'));
      }
    }
    return out;
  }

  /** A representative line for the settings preview. Short, no name. */
  function sample(key) {
    const T = TONES[key] || TONES.warm;
    const pool = T.reminders && T.reminders.water;
    if (pool && pool.short && pool.short.length) return String(pool.short[0]);
    if (T.frames && T.frames.length) return T.frames[0]('about an hour', ASK.water);
    return '';
  }

  return {
    reminderLine, reminderStage, STAGE,
    doneLine, laterLine, skipLine,
    petLine, treatLine, owLine,
    greeting, signOff, checkinTitle, eodTitle, freshStartLine,
    fridayTitle, paydayTitle, allDoneTitle,
    name, addressed, elapsedPhrase, resolve,
    allLines, allReminderLines, sample, list, toneKey, TONES, ORDER, ASK
  };
})();
