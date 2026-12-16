import { test } from 'node:test';
import assert from 'node:assert/strict';
import { report, csv } from '../src/stats.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const job = (end, h, result = 'finished', file = 'vase') => ({ file, startedAt: end - h * 3600_000, finishedAt: end, durationS: h * 3600, layers: 10, result });
const now = at(2026, 12, 16, 18);

test('Statistik: Zeitraum, Ergebnisse, Dauer, Wochentage, Dateien', () => {
  const jobs = [
    job(at(2026, 12, 16), 2),
    job(at(2026, 12, 16, 15), 1, 'failed', 'clip'),
    job(at(2026, 12, 14), 4),
    job(at(2026, 12, 10, 1), 3, 'cancelled', 'clip'), // beginnt vor dem Zeitraum
    job(at(2026, 12, 9, 23), 5), // knapp davor
  ];
  const r = report(jobs, '7d', now);
  assert.deepEqual([r.total, r.finished, r.failed, r.cancelled, r.successRate], [4, 2, 1, 1, 50]);
  assert.deepEqual([r.hours, r.lostHours, r.avgS, r.layers], [10, 4, 3 * 3600, 40]);
  assert.deepEqual(r.longest, { file: 'vase', durationS: 4 * 3600 });
  assert.equal(r.buckets.length, 7);
  assert.deepEqual([r.buckets[0].start, r.buckets.at(-1).start], ['2026-12-10', '2026-12-16']);
  assert.deepEqual(r.buckets.at(-1).prints, { finished: 1, failed: 1, cancelled: 0 });
  assert.deepEqual(r.buckets.at(-1).hours, { finished: 2, failed: 1, cancelled: 0 });
  assert.deepEqual(r.weekdays, [1, 0, 2, 1, 0, 0, 0], 'Montag zuerst');
  assert.deepEqual(r.files.map((f) => [f.file, f.prints, f.finished, f.hours]), [['vase', 2, 2, 6], ['clip', 2, 0, 4]]);
  // 2+1+4 h und vom vierten Druck nur die Stunde im Zeitraum, in 6 Tagen und 18 Stunden
  assert.equal(r.utilization, Math.round((8 / 162) * 100));
});

test('Statistik: 30 Tage, 12 Monate, alles, leer', () => {
  assert.equal(report([], '30d', now).buckets.length, 30);
  const y = report([job(at(2026, 1, 5), 1)], '12m', now);
  assert.equal(y.buckets.length, 12);
  assert.equal(y.buckets[0].prints.finished, 1);
  assert.equal(report([job(at(2026, 10, 5), 1)], 'all', now).buckets.length, 3);
  const years = report([job(at(2023, 3, 1), 1)], 'all', now);
  assert.deepEqual([years.unit, years.buckets.length], ['year', 4]);
  const none = report([], 'all', now);
  assert.deepEqual([none.total, none.successRate, none.avgS, none.utilization, none.longest], [0, null, null, null, null]);
});

test('CSV: Anführungszeichen und Formeln', () => {
  const out = csv([job(at(2026, 12, 1), 1, 'finished', '=SUM("a")')]);
  assert.match(out, /"'=SUM\(""a""\)";/);
  assert.equal(out.trim().split('\r\n').length, 2);
});
