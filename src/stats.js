// Auswertung des Druckverlaufs für einen Zeitraum. Reine Funktion – Zeitzone über TZ.
export const RANGES = ['7d', '30d', '12m', 'all'];
const RESULTS = ['finished', 'failed', 'cancelled'];
const hours = (s) => Math.round(s / 360) / 10;

/** Anfang des Tages / Monats / Jahres, um n Einheiten verschoben (beachtet Sommerzeit) */
const startOf = (unit, ms, n = 0) => {
  const d = new Date(ms);
  if (unit === 'day') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  if (unit === 'month') return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
  return new Date(d.getFullYear() + n, 0, 1).getTime();
};

/** Kalendertag als Text: der Browser kann in einer anderen Zeitzone stehen als der Server */
const dayOf = (ms) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

/**
 * @param {{file: string|null, startedAt: number, finishedAt: number, durationS: number, layers: number, result: string}[]} jobs
 * Ein Druck zählt zu dem Tag, an dem er endete.
 */
export function report(jobs, range, now = Date.now()) {
  const oldest = jobs.reduce((a, j) => Math.min(a, j.startedAt), now);
  let unit = 'month';
  let from;
  if (range === '7d') { unit = 'day'; from = startOf('day', now, -6); }
  else if (range === '30d') { unit = 'day'; from = startOf('day', now, -29); }
  else if (range === '12m') from = startOf('month', now, -11);
  else {
    // alles: monatlich, ab zwei Jahren jährlich
    if (startOf('month', now, -23) > oldest) unit = 'year';
    from = startOf(unit, oldest);
  }

  const buckets = [];
  for (let start = from; start <= now; start = startOf(unit, start, 1)) {
    buckets.push({ start, prints: { finished: 0, failed: 0, cancelled: 0 }, seconds: { finished: 0, failed: 0, cancelled: 0 } });
  }
  const count = { finished: 0, failed: 0, cancelled: 0 };
  const seconds = { finished: 0, failed: 0, cancelled: 0 };
  const weekdays = [0, 0, 0, 0, 0, 0, 0]; // Montag zuerst
  const files = new Map();
  let busyMs = 0;
  let layers = 0;
  let longest = null;

  for (const j of jobs) {
    if (j.finishedAt < from || j.finishedAt > now) continue;
    const r = RESULTS.includes(j.result) ? j.result : 'cancelled';
    count[r]++;
    seconds[r] += j.durationS;
    layers += j.layers || 0;
    busyMs += j.finishedAt - Math.max(from, j.startedAt);
    const b = buckets.findLast((x) => x.start <= j.finishedAt);
    b.prints[r]++;
    b.seconds[r] += j.durationS;
    weekdays[(new Date(j.finishedAt).getDay() + 6) % 7]++;
    if (r === 'finished' && (!longest || j.durationS > longest.durationS)) longest = { file: j.file, durationS: j.durationS };
    if (j.file) {
      const f = files.get(j.file) ?? { file: j.file, prints: 0, finished: 0, seconds: 0 };
      f.prints++;
      if (r === 'finished') f.finished++;
      f.seconds += j.durationS;
      files.set(j.file, f);
    }
  }

  const total = count.finished + count.failed + count.cancelled;
  const allSeconds = seconds.finished + seconds.failed + seconds.cancelled;
  // Auslastung erst ab dem ersten bekannten Druck – davor lief Printwatch noch nicht
  const span = now - Math.max(from, oldest);
  return {
    range, unit, from, total, ...count,
    successRate: total ? Math.round((count.finished / total) * 100) : null,
    hours: hours(allSeconds),
    lostHours: hours(seconds.failed + seconds.cancelled),
    avgS: count.finished ? Math.round(seconds.finished / count.finished) : null,
    longest,
    layers,
    utilization: total && span > 0 ? Math.min(100, Math.round((busyMs / span) * 100)) : null,
    buckets: buckets.map((b) => ({ start: dayOf(b.start), prints: b.prints, hours: Object.fromEntries(RESULTS.map((r) => [r, hours(b.seconds[r])])) })),
    weekdays,
    files: [...files.values()].sort((a, b) => b.prints - a.prints || b.seconds - a.seconds).slice(0, 5).map(({ seconds: s, ...f }) => ({ ...f, hours: hours(s) })),
  };
}

/** Verlauf als CSV (Semikolon wegen Excel auf Deutsch). Dateinamen, die wie Formeln aussehen, werden entschärft. */
export function csv(jobs) {
  const cell = (v) => {
    const s = String(v ?? '');
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
  };
  const rows = jobs.map((j) => [cell(j.file), new Date(j.startedAt).toISOString(), new Date(j.finishedAt).toISOString(), j.durationS, j.layers, j.result].join(';'));
  return '﻿' + ['file;started;finished;duration_s;layers;result', ...rows].join('\r\n') + '\r\n';
}
