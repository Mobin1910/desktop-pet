/* Time helpers.
   Everything is derived from wall-clock time on demand — nothing accumulates a
   counter — so sleep/wake, a timezone change or the user dragging the system
   clock cannot desynchronise the schedule. */
window.P = window.P || {};

P.time = (function () {
  function now() { return Date.now(); }

  function dayKey(ts) {
    const d = new Date(ts == null ? Date.now() : ts);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  /** "22:30" -> 1350 minutes past local midnight. Tolerant of junk. */
  function parseHM(s, fallback) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m) return fallback == null ? 0 : fallback;
    const h = P.util.clamp(parseInt(m[1], 10), 0, 23);
    const mm = P.util.clamp(parseInt(m[2], 10), 0, 59);
    return h * 60 + mm;
  }

  function formatHM(mins) {
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /** Human 12h label, e.g. 1350 -> "10:30 PM" */
  function label(mins) {
    let h = Math.floor(mins / 60), m = mins % 60;
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) h = 12;
    return `${h}:${String(m).padStart(2, '0')} ${ap}`;
  }

  function minutesOfDay(ts) {
    const d = new Date(ts == null ? Date.now() : ts);
    return d.getHours() * 60 + d.getMinutes();
  }

  /** Timestamp of local midnight for the day containing ts. */
  function startOfDay(ts) {
    const d = new Date(ts == null ? Date.now() : ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function atMinutes(ts, mins) { return startOfDay(ts) + mins * 60000; }

  function daysBetween(keyA, keyB) {
    const a = new Date(keyA + 'T00:00:00');
    const b = new Date(keyB + 'T00:00:00');
    return Math.round((b - a) / 86400000);
  }

  function addDays(key, n) {
    const d = new Date(key + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return dayKey(d.getTime());
  }

  /** 0 = Sunday … 5 = Friday, 6 = Saturday */
  function weekday(ts) { return new Date(ts == null ? Date.now() : ts).getDay(); }
  function isFriday(ts) { return weekday(ts) === 5; }
  function isWeekend(ts) { const d = weekday(ts); return d === 0 || d === 6; }

  function withinWindow(mins, fromMins, toMins) {
    // Windows that wrap past midnight are supported (e.g. 22:00 -> 02:00).
    if (fromMins <= toMins) return mins >= fromMins && mins <= toMins;
    return mins >= fromMins || mins <= toMins;
  }

  function relative(ts) {
    const diff = Date.now() - ts;
    const m = Math.round(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  }

  /** Day of month the salary celebration should land on for a given month.
      A salary day that falls on a weekend moves back to the Friday before,
      which is how payroll actually behaves. `31` means "last day of month". */
  function salaryDateFor(ts, salaryDay) {
    if (!salaryDay) return null;
    const d = new Date(ts);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    let target = salaryDay >= 31 ? lastDay : Math.min(salaryDay, lastDay);
    const probe = new Date(d.getFullYear(), d.getMonth(), target);
    const wd = probe.getDay();
    if (wd === 6) target -= 1;        // Saturday -> Friday
    else if (wd === 0) target -= 2;   // Sunday   -> Friday
    if (target < 1) target = 1;
    return dayKey(new Date(d.getFullYear(), d.getMonth(), target).getTime());
  }

  return { now, dayKey, parseHM, formatHM, label, minutesOfDay, startOfDay, atMinutes,
           daysBetween, addDays, weekday, isFriday, isWeekend, withinWindow, relative,
           salaryDateFor };
})();
