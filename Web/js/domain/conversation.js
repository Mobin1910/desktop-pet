/* Conversation layer.

   A local, rule-based intent parser. It is deliberately behind a provider
   interface: `setProvider(fn)` swaps in an AI backend later without any other
   file changing, and the built-in parser stays as the offline default so the
   app never depends on a network or a vendor. */
window.P = window.P || {};

P.conversation = (function () {
  const U = P.util;
  const T = P.time;

  const INTENT = {
    ADD: 'ADD',
    COMPLETE: 'COMPLETE',
    MOVE: 'MOVE',
    DROP: 'DROP',
    REMIND: 'REMIND',
    LIST: 'LIST',
    NOTHING_DONE: 'NOTHING_DONE',
    ALL_DONE: 'ALL_DONE',
    SMALLTALK: 'SMALLTALK',
    UNKNOWN: 'UNKNOWN'
  };

  /* Optional external brain. Must return the same {intents:[…]} shape. */
  let provider = null;
  function setProvider(fn) { provider = fn; }
  function hasProvider() { return !!provider; }

  /* ------------------------------------------------------------- splitting */

  /** "finish presentation, call John, send invoice and buy groceries"
       -> four items. Handles newlines, bullets, numbering, commas, "and", "&". */
  function splitList(text) {
    const s = String(text || '').trim();
    if (!s) return [];

    // Line-based input wins outright — if someone typed lines, they meant lines.
    const lines = s.split(/[\n;]+/).map(x => x.trim()).filter(Boolean);
    if (lines.length > 1) return lines.map(cleanItem).filter(Boolean);

    const out = [];
    for (const chunk of s.split(/\s*,\s*|\s+&\s+/)) {
      for (const piece of splitOnAnd(chunk)) out.push(piece);
    }
    return out.map(cleanItem).filter(Boolean);
  }

  const VERBS = /\b(call|email|send|finish|write|buy|book|pay|review|fix|ship|draft|read|clean|submit|file|prep|prepare|check|update|renew|cancel|order|collect|pick|reply|schedule|plan|make|build|test|deploy|refactor|design|print|sign|upload|download|watch|water|feed|wash|tidy|message|text|ring|ask|confirm|chase|invoice|book)\b/i;

  /** Does this clause read as a new instruction rather than a continuation? */
  function startsWithVerb(s) {
    return new RegExp('^\\s*(?:then\\s+|also\\s+|please\\s+)?' + VERBS.source.slice(2), 'i')
      .test(String(s || '').trim());
  }

  /* "and" is the hard case: it joins separate tasks ("call the bank and email
     Priya") but also lives inside a single noun phrase ("the black and white
     mockup"). The reliable signal is whether what follows starts with an action
     verb — length alone wrongly split "black and white". */
  function splitOnAnd(chunk) {
    const parts = String(chunk || '').split(/\s+\band\s+then\b\s+|\s+\band\b\s+/i);
    if (parts.length < 2) return [chunk];
    const out = [parts[0]];
    for (let i = 1; i < parts.length; i++) {
      if (startsWithVerb(parts[i])) out.push(parts[i]);
      else out[out.length - 1] += ' and ' + parts[i];
    }
    return out;
  }

  function cleanItem(s) {
    return String(s || '')
      .replace(/^\s*(?:[-*•·–]|\d+[.)])\s*/, '')
      .replace(/^\s*(?:and|then|also|plus)\s+/i, '')
      .replace(/\s+/g, ' ')
      .replace(/[.\s]+$/, '')
      .trim();
  }

  /* ------------------------------------------------------------- date words */

  function parseWhen(text) {
    const s = String(text || '').toLowerCase();
    if (/\btomorrow\b/.test(s)) return { offset: 1, label: 'tomorrow' };
    if (/\btoday\b|\btonight\b/.test(s)) return { offset: 0, label: 'today' };
    if (/\bnext week\b/.test(s)) return { offset: 7, label: 'next week' };
    if (/\bmonday\b/.test(s)) return { weekday: 1, label: 'Monday' };
    if (/\btuesday\b/.test(s)) return { weekday: 2, label: 'Tuesday' };
    if (/\bwednesday\b/.test(s)) return { weekday: 3, label: 'Wednesday' };
    if (/\bthursday\b/.test(s)) return { weekday: 4, label: 'Thursday' };
    if (/\bfriday\b/.test(s)) return { weekday: 5, label: 'Friday' };
    if (/\bweekend\b|\bsaturday\b/.test(s)) return { weekday: 6, label: 'the weekend' };
    if (/\bsunday\b/.test(s)) return { weekday: 0, label: 'Sunday' };
    return null;
  }

  function whenToDayKey(when) {
    const today = T.dayKey();
    if (!when) return today;
    if (when.offset != null) return T.addDays(today, when.offset);
    if (when.weekday != null) {
      const cur = T.weekday();
      let delta = (when.weekday - cur + 7) % 7;
      if (delta === 0) delta = 7;
      return T.addDays(today, delta);
    }
    return today;
  }

  /** "at 4", "at 4pm", "at 16:30" -> minutes past midnight */
  function parseClock(text) {
    const s = String(text || '').toLowerCase();
    let m = /\bat\s+(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(s);
    if (m) {
      let h = parseInt(m[1], 10);
      const mm = parseInt(m[2], 10);
      if (m[3] === 'pm' && h < 12) h += 12;
      if (m[3] === 'am' && h === 12) h = 0;
      return h * 60 + mm;
    }
    m = /\bat\s+(\d{1,2})\s*(am|pm)?\b/.exec(s);
    if (m) {
      let h = parseInt(m[1], 10);
      if (m[2] === 'pm' && h < 12) h += 12;
      else if (m[2] === 'am' && h === 12) h = 0;
      // Bare "at 4" during a working day almost always means the afternoon.
      else if (!m[2] && h >= 1 && h <= 7) h += 12;
      return h * 60;
    }
    return null;
  }

  /* ---------------------------------------------------------------- parsing */

  /**
   * @param text  what the user typed
   * @param ctx   { mode: 'checkin' | 'chat' | 'eod', tasks: Task[] }
   * @returns Promise<{intents: Array<{type, …}>, reply?: string}>
   */
  async function parse(text, ctx) {
    if (provider) {
      try {
        const res = await provider(text, ctx, { INTENT, splitList, parseWhen, parseClock });
        if (res && Array.isArray(res.intents)) return res;
      } catch (e) {
        console.warn('[conversation] provider failed, using local parser', e);
      }
    }
    return local(text, ctx || {});
  }

  function local(raw, ctx) {
    const text = String(raw || '').trim();
    const s = text.toLowerCase();
    const pool = ctx.tasks || P.tasks.forToday();
    const intents = [];

    if (!text) return { intents: [] };

    /* --- nothing happened today ------------------------------------------ */
    if (/\b(nothing|none of (them|these|it)|didn'?t get to (any|them|these|it)|no time|zero|not really)\b/.test(s)
        && s.length < 60) {
      intents.push({ type: INTENT.NOTHING_DONE });
      return { intents };
    }

    /* --- everything is done ---------------------------------------------- */
    if (/\b(all (of them|done|of it)|everything|finished (them|it) all|done with everything)\b/.test(s)) {
      intents.push({ type: INTENT.ALL_DONE });
      return { intents };
    }

    /* --- what's left ------------------------------------------------------ */
    if (/\b(what('| i)?s (left|remaining|still)|what do i have|show (me )?(my )?(tasks|list|today)|remaining|what'?s next|list)\b/.test(s)) {
      intents.push({ type: INTENT.LIST });
      return { intents };
    }

    /* --- explicit add ----------------------------------------------------- */
    let m = /^(?:add|new task|remember to|i need to|i have to|todo:?|task:?)\s+(.+)$/i.exec(text);
    if (m) {
      const when = parseWhen(m[1]);
      const titles = splitList(stripWhen(m[1]));
      if (titles.length) {
        intents.push({ type: INTENT.ADD, titles, targetDate: whenToDayKey(when), whenLabel: when && when.label });
        return { intents };
      }
    }

    /* --- reminder --------------------------------------------------------- */
    m = /^(?:remind me (?:about|to|of)?)\s*(.+)$/i.exec(text);
    if (m) {
      const at = parseClock(text);
      const when = parseWhen(m[1]);
      const title = cleanItem(stripWhen(m[1]).replace(/\bat\s+\d{1,2}(:\d{2})?\s*(am|pm)?\b/i, ''));
      if (title) {
        intents.push({ type: INTENT.REMIND, title, atMinutes: at,
                       targetDate: whenToDayKey(when), whenLabel: when && when.label });
        return { intents };
      }
    }

    /* --- drop / let go ---------------------------------------------------- */
    m = /^(?:forget|drop|remove|delete|cancel|let go of)\s+(.+)$/i.exec(text);
    if (m) {
      const hit = P.tasks.find(m[1], pool);
      if (hit) { intents.push({ type: INTENT.DROP, taskId: hit.task.id, title: hit.task.title }); return { intents }; }
      intents.push({ type: INTENT.UNKNOWN, phrase: m[1], wanted: 'drop' });
      return { intents };
    }

    /* --- move / reschedule ------------------------------------------------ */
    m = /^(?:move|push|postpone|reschedule|shift|defer)\s+(.+?)(?:\s+(?:to|until|till)\s+(.+))?$/i.exec(text);
    if (m) {
      const when = parseWhen(m[2] || text) || { offset: 1, label: 'tomorrow' };
      const hit = P.tasks.find(m[1], pool);
      if (hit) {
        intents.push({ type: INTENT.MOVE, taskId: hit.task.id, title: hit.task.title,
                       targetDate: whenToDayKey(when), whenLabel: when.label });
        return { intents };
      }
      intents.push({ type: INTENT.UNKNOWN, phrase: m[1], wanted: 'move' });
      return { intents };
    }

    /* --- completion ------------------------------------------------------- */
    m = /^(?:i(?:'ve| have)?\s+)?(?:just\s+)?(?:finished|completed|done(?:\s+with)?|did|sent|called|paid|bought|shipped|submitted|wrote)\s+(.+)$/i.exec(text);
    if (m) {
      const phrase = m[1];
      const hits = P.tasks.findAll(phrase, pool.filter(t => t.status === 'open'));
      if (hits.length) {
        intents.push({ type: INTENT.COMPLETE, taskId: hits[0].task.id, title: hits[0].task.title,
                       alternatives: hits.slice(1, 3).map(h => ({ id: h.task.id, title: h.task.title })) });
        return { intents };
      }
      // Nothing matched — treat it as something they did that wasn't on the list.
      intents.push({ type: INTENT.ADD, titles: splitList(phrase), targetDate: T.dayKey(),
                     completeImmediately: true });
      return { intents };
    }

    /* --- bare completion phrasing: "presentation done" ------------------- */
    m = /^(.+?)\s+(?:is\s+)?(?:done|finished|complete|sorted|sent)$/i.exec(text);
    if (m) {
      const hit = P.tasks.find(m[1], pool.filter(t => t.status === 'open'));
      if (hit) { intents.push({ type: INTENT.COMPLETE, taskId: hit.task.id, title: hit.task.title }); return { intents }; }
    }

    /* --- greetings / thanks ---------------------------------------------- */
    if (/^(hi|hey|hello|yo|sup|thanks|thank you|ta|cheers|good morning|morning|night|goodnight)\b/i.test(s) && s.length < 30) {
      intents.push({ type: INTENT.SMALLTALK, text: s });
      return { intents };
    }

    /* --- default: it's a list of things to do ---------------------------- */
    const when = parseWhen(text);
    const titles = splitList(stripWhen(text));
    if (titles.length) {
      intents.push({ type: INTENT.ADD, titles, targetDate: whenToDayKey(when), whenLabel: when && when.label });
      return { intents };
    }

    intents.push({ type: INTENT.UNKNOWN, phrase: text });
    return { intents };
  }

  /* Note: newlines are preserved. Collapsing all whitespace here used to turn a
     typed multi-line list into one long line before splitList ever saw it. */
  function stripWhen(s) {
    return String(s || '')
      .replace(/\b(by|on|for)?[ \t]*(tomorrow|today|tonight|next week|this weekend)\b/gi, ' ')
      .replace(/[ \t]+/g, ' ')
      .split('\n').map(l => l.trim()).join('\n')
      .trim();
  }

  // `local` is exported so the parser can be tested synchronously without
  // going through the async provider path.
  return { INTENT, parse, local, setProvider, hasProvider, splitList, splitOnAnd,
           startsWithVerb, parseWhen, parseClock, whenToDayKey, cleanItem };
})();
