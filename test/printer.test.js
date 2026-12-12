import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapBambu, bambuReason } from '../src/printer/bambu.js';
import { mapMoonraker, moonraker } from '../src/printer/moonraker.js';
import { demo } from '../src/printer/demo.js';
import { fromEnv, defaultName } from '../src/printer/index.js';

test('Bambu: Druck, Pause, fertig, Temperaturen', () => {
  const s = mapBambu({ gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 73, layer_num: 88, total_layer_num: 210, subtask_name: 'vase', nozzle_temper: 219.6, nozzle_target_temper: 220, bed_temper: 59.94, bed_target_temper: 60 });
  assert.equal(s.state, 'printing');
  assert.equal(s.progress, 0.42);
  assert.equal(s.remainingS, 73 * 60);
  assert.deepEqual(s.layer, { current: 88, total: 210 });
  assert.deepEqual(s.temps, { nozzle: { current: 219.6, target: 220 }, bed: { current: 59.9, target: 60 } });
  assert.equal(mapBambu({ gcode_state: 'PAUSE' }).state, 'paused');
  const done = mapBambu({ gcode_state: 'FINISH', mc_percent: 100, subtask_name: 'vase' });
  assert.equal(done.state, 'idle');
  assert.equal(done.result, 'finished');
  assert.equal(done.file, null, 'ohne laufenden Druck kein Dateiname');
  assert.match(bambuReason({ code: 5 }), /PRINTER_CODE/);
  assert.match(bambuReason({ code: 'EHOSTUNREACH' }), /PRINTER_HOST/);
});

test('Moonraker: Werte, Restzeit aus Dauer und Fortschritt, Fehlermeldungen', async () => {
  const s = mapMoonraker({ result: { status: { print_stats: { state: 'printing', filename: 'clip.gcode', print_duration: 600, info: { current_layer: 10, total_layer: 40 } }, virtual_sdcard: { progress: 0.25 }, extruder: { temperature: 210, target: 210 }, heater_bed: { temperature: 55, target: 55 } } } });
  assert.equal(s.remainingS, 1800);
  assert.equal(s.elapsedS, 600);
  assert.equal(s.file, 'clip.gcode');
  assert.equal(mapMoonraker({ result: { status: { print_stats: { state: 'complete' } } } }).result, 'finished');
  const denied = moonraker({ host: '10.0.0.2:7125', fetchFn: async () => new Response('', { status: 401 }) });
  await assert.rejects(denied.read(), /PRINTER_API_KEY/);
  const down = moonraker({ host: '10.0.0.2:7125', fetchFn: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.read(), /PRINTER_HOST/);
});

test('Demo: druckt, dann Pause; Konfigurationsfehler werden lesbar gemeldet', async () => {
  let t = 0;
  const d = demo({ now: () => t });
  t = 10_000;
  const s = await d.read();
  assert.equal(s.state, 'printing');
  assert.equal(s.layer.current, 6);
  t = 180 * 2000 + 1000;
  assert.equal((await d.read()).state, 'idle');
  await assert.rejects(fromEnv({ PRINTER_TYPE: 'bambu' }).read(), /Not set up yet/);
  await assert.rejects(fromEnv({ PRINTER_TYPE: 'octo' }).read(), /Unknown PRINTER_TYPE/);
  assert.equal(defaultName({ type: 'demo' }), 'Demo printer');
  assert.equal(defaultName({ type: 'bambu', model: 'A1' }), 'Bambu Lab A1');
  assert.equal(defaultName({ type: 'bambu', name: 'Werkstatt' }), 'Werkstatt');
});
