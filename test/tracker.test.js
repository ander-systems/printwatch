import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tracker } from '../src/tracker.js';

const s = (state, extra = {}) => ({ state, file: null, progress: null, layer: { current: null, total: null }, elapsedS: null, result: null, ...extra });

test('Verlauf: Start, Ende, Ergebnis, offline beendet nichts, übersteht Neustart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pw-'));
  let t = 1_000_000;
  const tr = await new Tracker(dir, () => t).load();
  await tr.observe(s('printing', { file: 'vase', progress: 0.1, layer: { current: 5, total: 100 } }));
  t += 60_000;
  await tr.observe(s('offline'));
  assert.ok(tr.current, 'offline ist kein Ende');

  // Neustart mitten im Druck
  const again = await new Tracker(dir, () => t).load();
  assert.equal(again.current.file, 'vase');
  t += 3_540_000;
  await again.observe(s('printing', { file: 'vase', progress: 1, layer: { current: 100, total: 100 } }));
  t += 1000;
  assert.equal(await again.observe(s('idle', { result: 'finished' })), true);
  assert.deepEqual(again.jobs[0], { file: 'vase', startedAt: 1_000_000, finishedAt: t, durationS: 3601, layers: 100, result: 'finished' });

  // abgebrochen: ohne Ergebnis und < 98 %
  await again.observe(s('printing', { file: 'clip', progress: 0.3 }));
  t += 600_000;
  await again.observe(s('idle'));
  assert.equal(again.jobs[0].result, 'cancelled');
  assert.deepEqual(again.stats(), { prints: 1, hours: 1, successRate: 50, last: again.jobs[0] });
  assert.equal(JSON.parse(readFileSync(join(dir, 'history.json'), 'utf8')).length, 2);
  assert.equal(JSON.parse(readFileSync(join(dir, 'current.json'), 'utf8')), null);
});

test('Dateiwechsel ohne erkennbares Ende zählt als zwei Drucke', async () => {
  let t = 0;
  const tr = await new Tracker(mkdtempSync(join(tmpdir(), 'pw-')), () => t).load();
  await tr.observe(s('printing', { file: 'a', progress: 0.99 }));
  t += 1000;
  await tr.observe(s('printing', { file: 'b', progress: 0.01 }));
  assert.equal(tr.jobs.length, 1);
  assert.equal(tr.jobs[0].result, 'finished');
  assert.equal(tr.current.file, 'b');
});
