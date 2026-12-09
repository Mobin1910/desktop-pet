/* The speech bubble.

   Positioned against the character every time it opens (and whenever the stage
   moves), so it always reads as coming *from* the pet rather than being a
   separate window that happened to appear nearby. */
window.P = window.P || {};

P.bubble = (function () {
  let el = null;
  let openState = false;
  let currentSpec = null;
  let autoTimer = null;
  let watchdog = null;
  let lastTouch = 0;
  let dismissHandler = null;

  /* If a bubble is opened and then ignored, the pet packs up and goes back to
     idle rather than sitting there with a panel open forever. */
  const INACTIVITY_MS = 120000;

  const E = P.util.escapeHTML;

  function mount(node) {
    el = node;
    // Any activity inside the bubble keeps the pet awake and resets the timeout.
    for (const ev of ['mousedown', 'keydown', 'input', 'mousemove']) {
      el.addEventListener(ev, touched, true);
    }
    el.addEventListener('mousedown', () => P.events.emit('USER_RETURNED', {}));
    P.events.on('STAGE_CHANGED', () => { if (openState) position(); });
  }

  function touched() { lastTouch = Date.now(); }

  /**
   * spec = {
   *   title, body, bodyStrong, html,
   *   tasks: [{id,title,status,carriedForwardCount}],
   *   sections: [{label, tasks:[…]}],
   *   stats: [{n, k}],
   *   input: {placeholder, hint, value, submitLabel},
   *   actions: [{label, id, variant}],
   *   wide: bool,
   *   autoDismissMs: number,
   *   onAction(id, payload), onTaskToggle(id), onSubmit(text), onDismiss()
   * }
   */
  /**
   * @returns true if the bubble actually opened.
   *
   * An empty bubble is never correct — it reads as the pet turning up and
   * saying nothing, and because the box keeps the `top` it was positioned at,
   * losing its content leaves the tail stranded above the character. Refuse to
   * open one and say so in the log, so the caller responsible is identifiable.
   */
  function open(spec) {
    currentSpec = spec || {};
    render(currentSpec);

    if (!el.innerHTML.trim()) {
      Bridge.call('shell.log', {
        msg: 'bubble: refused an empty spec — keys=' + JSON.stringify(Object.keys(currentSpec)) +
             ' title=' + JSON.stringify(currentSpec.title)
      }).catch(function () {});
      el.classList.remove('open');
      openState = false;
      clearTimeout(autoTimer);
      clearInterval(watchdog);
      P.hits.refresh();
      return false;
    }

    el.classList.toggle('wide', !!currentSpec.wide);
    openState = true;
    // Two frames: one to lay out and measure, one to animate in.
    requestAnimationFrame(() => {
      position();
      requestAnimationFrame(() => {
        el.classList.add('open');
        P.hits.refresh();
        if (currentSpec.input) focusInput();
      });
    });

    /* Inactivity watchdog — the backstop for bubbles that wait on you (a
       checklist, a check-in). Anything with its own autoDismissMs already knows
       when to leave, so the watchdog stands aside rather than cutting a long
       dwell short. */
    lastTouch = Date.now();
    clearInterval(watchdog);
    const idleLimit = Math.max(INACTIVITY_MS, currentSpec.autoDismissMs || 0);
    watchdog = setInterval(() => {
      if (!openState) { clearInterval(watchdog); return; }
      if (Date.now() - lastTouch < idleLimit) return;
      clearInterval(watchdog);
      if (currentSpec && currentSpec.onTimeout) currentSpec.onTimeout();
      else if (currentSpec && currentSpec.onDismiss) currentSpec.onDismiss();
      else close();
    }, 5000);

    clearTimeout(autoTimer);
    if (currentSpec.autoDismissMs) {
      autoTimer = setTimeout(() => {
        if (openState && currentSpec === spec) {
          if (spec.onAutoDismiss) spec.onAutoDismiss();
          else close();
        }
      }, currentSpec.autoDismissMs);
    }
    return true;
  }

  function close() {
    clearTimeout(autoTimer);
    clearInterval(watchdog);
    if (!openState) return;
    openState = false;
    el.classList.remove('open');
    Bridge.call('pet.setKeyboard', { enabled: false }).catch(() => {});
    setTimeout(() => {
      if (!openState) { el.innerHTML = ''; P.hits.refresh(); }
    }, 260);
    P.hits.refresh();
  }

  const isOpen = () => openState;

  /* ---------------------------------------------------------------- render */

  function render(s) {
    const parts = [];

    if (s.title) parts.push(`<p class="b-title">${E(s.title)}</p>`);
    if (s.body) parts.push(`<p class="b-body">${E(s.body)}</p>`);
    if (s.bodyStrong) parts.push(`<p class="b-body strong">${E(s.bodyStrong)}</p>`);
    if (s.html) parts.push(s.html);

    if (s.stats && s.stats.length) {
      parts.push('<div class="b-stats">' + s.stats.map(st =>
        `<div class="b-stat"><div class="n">${E(st.n)}</div><div class="k">${E(st.k)}</div></div>`
      ).join('') + '</div>');
    }

    if (s.tasks) parts.push(taskList(s.tasks));

    if (s.sections) {
      for (const sec of s.sections) {
        if (!sec.tasks || !sec.tasks.length) continue;
        parts.push(`<div class="b-sec"><h4>${E(sec.label)}</h4>${taskList(sec.tasks, sec.readonly)}</div>`);
      }
    }

    if (s.input) {
      parts.push(
        `<div class="b-input-wrap">
           <textarea class="b-input" rows="2"
             placeholder="${E(s.input.placeholder || '')}">${E(s.input.value || '')}</textarea>
           ${s.input.hint ? `<div class="b-hint">${E(s.input.hint)}</div>` : ''}
         </div>`);
    }

    if (s.actions && s.actions.length) {
      parts.push('<div class="b-actions">' + s.actions.map(a =>
        `<button class="b-btn ${a.variant || ''}" data-action="${E(a.id)}">${E(a.label)}</button>`
      ).join('') + '</div>');
    }

    el.innerHTML = parts.join('');
    wire(s);
  }

  function taskList(tasks, readonly) {
    if (!tasks.length) return '';
    return '<ul class="b-tasks">' + tasks.map(t => {
      const done = t.status === 'done';
      const carried = t.carriedForwardCount > 0
        ? `<span class="carried">${t.carriedForwardCount === 1 ? 'from yesterday' : t.carriedForwardCount + 'd'}</span>` : '';
      return `<li class="${done ? 'done' : ''}" data-task="${E(t.id)}">
        <span class="tick" ${readonly ? 'data-readonly="1"' : ''}>✓</span>
        <span class="label">${E(t.title)}</span>${carried}</li>`;
    }).join('') + '</ul>';
  }

  function wire(s) {
    el.querySelectorAll('button[data-action]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        // Must not reach the bubble's own dismiss handler: pressing an action
        // re-renders the bubble, and the very same click would then land on the
        // freshly-attached click-to-dismiss listener and close the reply
        // instantly — which showed up as an empty box.
        ev.stopPropagation();
        const input = el.querySelector('textarea.b-input');
        const text = input ? input.value.trim() : '';
        if (s.onAction) s.onAction(btn.dataset.action, { text: text });
      });
    });

    el.querySelectorAll('li[data-task] .tick').forEach(tick => {
      if (tick.dataset.readonly) return;
      tick.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const li = tick.closest('li[data-task]');
        if (s.onTaskToggle) s.onTaskToggle(li.dataset.task, li);
      });
    });

    const input = el.querySelector('textarea.b-input');
    if (input) {
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          const text = input.value.trim();
          // Enter on an empty box means "I'm done here".
          if (!text) {
            if (s.onEmptySubmit) s.onEmptySubmit();
            else if (s.onDismiss) s.onDismiss();
            return;
          }
          if (s.onSubmit) s.onSubmit(text);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          if (s.onDismiss) s.onDismiss(); else close();
        }
      });
      input.addEventListener('input', () => {
        // Grow with content, then let the bubble re-anchor.
        input.style.height = 'auto';
        input.style.height = Math.min(130, input.scrollHeight) + 'px';
        position();
      });
    }

    // Escape and arrow-key affordances for keyboard users without an input.
    if (!input && s.actions && s.actions.length) {
      el.setAttribute('tabindex', '-1');
    }

    /* A bubble that just says something and waits stays up for a while, so
       clicking it anywhere should send it away rather than forcing a wait. */
    /* Re-rendering in place must not stack up dismiss handlers — `once` only
       removes a listener after it fires, so a replaced bubble would otherwise
       accumulate one per render and dismiss several times over. */
    if (dismissHandler) { el.removeEventListener('click', dismissHandler); dismissHandler = null; }
    const passive = !input && !(s.actions && s.actions.length) && !s.tasks && !s.sections;
    el.classList.toggle('dismissable', passive);
    if (passive) {
      dismissHandler = (ev) => {
        ev.preventDefault();
        if (s.onAutoDismiss) s.onAutoDismiss();
        else if (s.onDismiss) s.onDismiss();
        else close();
      };
      // Armed on the next tick, so a click still propagating from whatever
      // triggered this render cannot immediately trip it.
      const armed = dismissHandler;
      setTimeout(() => {
        if (dismissHandler === armed && openState) el.addEventListener('click', armed);
      }, 0);
    }
  }

  function focusInput() {
    Bridge.call('pet.setKeyboard', { enabled: true }).then(() => {
      const input = el.querySelector('textarea.b-input');
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }).catch(() => {});
  }

  /* -------------------------------------------------------------- position */

  function position() {
    if (!el) return;
    const stage = P.engine.getStage();
    const c = P.engine.charRect();

    // Measure while visible-but-transparent so the height is real.
    const W = el.offsetWidth;
    const H = el.offsetHeight;
    const gap = 13;

    const roomAbove = c.y;                             // inside the stage
    const below = roomAbove < H + gap + 6;
    el.classList.toggle('below', below);

    let top = below ? (c.y + c.h + gap) : (c.y - H - gap);
    top = P.util.clamp(top, 6, Math.max(6, stage.h - H - 6));

    const centre = c.x + c.w / 2;
    let left = P.util.clamp(centre - W / 2, 8, Math.max(8, stage.w - W - 8));

    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.style.setProperty('--tail-x', P.util.clamp(centre - left, 18, W - 18).toFixed(1) + 'px');
  }

  /* -------------------------------------------------- live list mutation ----
     The add-task flow keeps the bubble open and the caret alive, so items are
     appended into the existing DOM rather than re-rendering the whole bubble
     (which would drop focus after every entry). */

  function ensureList() {
    let ul = el.querySelector('ul.b-tasks');
    if (ul) return ul;
    ul = document.createElement('ul');
    ul.className = 'b-tasks';
    const anchor = el.querySelector('.b-input-wrap');
    if (anchor) el.insertBefore(ul, anchor);
    else {
      const actions = el.querySelector('.b-actions');
      actions ? el.insertBefore(ul, actions) : el.appendChild(ul);
    }
    return ul;
  }

  function appendTasks(tasks, onToggle) {
    if (!tasks || !tasks.length) return;
    const ul = ensureList();
    for (const t of tasks) {
      if (ul.querySelector(`li[data-task="${t.id}"]`)) continue;
      const li = document.createElement('li');
      li.dataset.task = t.id;
      li.className = 'fresh';
      li.innerHTML = `<span class="tick">✓</span><span class="label">${E(t.title)}</span>`;
      li.querySelector('.tick').addEventListener('click', (ev) => {
        ev.preventDefault();
        if (onToggle) onToggle(t.id, li);
      });
      ul.appendChild(li);
      requestAnimationFrame(() => li.classList.remove('fresh'));
    }
    position();
    P.hits.refresh();
  }

  function removeTask(id) {
    const li = el.querySelector(`li[data-task="${id}"]`);
    if (li) { li.remove(); position(); P.hits.refresh(); }
  }

  /** Clear the box, keep the caret, and let the user carry straight on typing. */
  function resetInput(placeholder) {
    const input = el.querySelector('textarea.b-input');
    if (!input) return;
    input.value = '';
    input.style.height = 'auto';
    if (placeholder) input.placeholder = placeholder;
    input.focus();
    position();
  }

  function setHeading(title, body) {
    const t = el.querySelector('.b-title');
    if (t && title != null) t.textContent = title;
    const b = el.querySelector('.b-body');
    if (b && body != null) b.textContent = body;
    position();
  }

  function taskCount() { return el.querySelectorAll('li[data-task]').length; }

  /** Bubble box in window coords, for the click-through hit test. */
  function rect() {
    if (!openState) return null;
    return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  }

  return { mount, open, close, isOpen, position, rect,
           appendTasks, removeTask, resetInput, setHeading, taskCount,
           get spec() { return currentSpec; } };
})();
