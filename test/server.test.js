// Startet Printwatch mit dem Demo-Drucker und prüft Seite, Schnittstellen und Live-Stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Seite, Sprache, /api/status, /api/public ohne Dateiname, SSE, Pfade', async (t) => {
  const proc = spawn(process.execPath, ['src/server.js'], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'pw-')), PRINTER_TYPE: 'demo', PRINTER_NAME: 'Bambu <A1>', POLL_MS: '200', PUBLIC_ORIGIN: 'https://example.com', ADMIN_PASSWORD: 'test-admin' } });
  t.after(() => proc.kill());
  await new Promise((ok) => proc.stdout.once('data', ok));
  await new Promise((ok) => setTimeout(ok, 400));
  const base = 'http://127.0.0.1:8080';

  assert.equal(await (await fetch(base + '/healthz')).text(), 'ok');
  const en = await (await fetch(base + '/', { headers: { 'accept-language': 'en-US' } })).text();
  assert.match(en, /<html lang="en">/);
  assert.match(en, /<span class="splash-name">Printwatch<\/span>/, 'Startanimation mit App-Namen');
  assert.match(en, /Bambu &#60;A1&#62;/, 'Druckername escaped');
  assert.doesNotMatch(en, /\{\{|style="/, 'alles ersetzt, keine Inline-Styles');
  const de = await (await fetch(base + '/', { headers: { 'accept-language': 'de-DE,de;q=0.9' } })).text();
  assert.match(de, /<html lang="de">/);
  assert.match(de, /Druckbett/);

  const s = await (await fetch(base + '/api/status')).json();
  assert.equal(s.state, 'printing');
  assert.equal(s.app, 'Printwatch');
  assert.ok(s.file);

  const pub = await fetch(base + '/api/public');
  assert.equal(pub.headers.get('access-control-allow-origin'), 'https://example.com');
  const p = await pub.json();
  assert.equal(p.state, 'printing');
  assert.equal('file' in p, false, 'kein Dateiname nach außen');

  const ctrl = new AbortController();
  const es = await fetch(base + '/api/events', { signal: ctrl.signal });
  assert.equal(es.headers.get('content-type'), 'text/event-stream');
  const reader = es.body.getReader();
  const { value } = await reader.read();
  assert.match(new TextDecoder().decode(value), /data: \{"app":"Printwatch"/);
  ctrl.abort();

  assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
  assert.equal((await fetch(base + '/setup.html')).status, 404, 'Vorlage nicht direkt abrufbar');

  // Einrichtung: gesperrt ohne Anmeldung, fremde Seiten abgewiesen, Token nie sichtbar
  const setupPage = await (await fetch(base + '/setup')).text();
  assert.match(setupPage, /data-form="login"/);
  assert.deepEqual(await (await fetch(base + '/api/setup')).json(), { locked: false, loggedIn: false });
  const post = (path, data, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers }, body: JSON.stringify(data) });
  assert.equal((await post('/api/setup/printer', { serial: 'X' })).status, 401);
  assert.equal((await post('/api/setup/login', { password: 'test-admin' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post('/api/setup/login', { password: 'nope' })).status, 401);
  const ok = await post('/api/setup/login', { password: 'test-admin' });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const me = await (await fetch(base + '/api/setup', { headers: { cookie } })).json();
  assert.equal(me.loggedIn, true);
  assert.equal(me.config.type, 'demo');
  assert.equal((await post('/api/setup/printer', { serial: 'SN 1' }, { cookie })).status, 400);
  const saved = await (await post('/api/setup/printer', { serial: '01P00A000000001', host: '192.168.1.50', code: 'abcd1234', name: 'Werkstatt' }, { cookie })).json();
  assert.equal(saved.config.hasCode, true);
  assert.equal('code' in saved.config, false, 'Zugangscode wird nie ausgeliefert');
  assert.equal((await fetch(base + '/api/files')).status, 401);
  assert.equal((await fetch(base + '/ander.css')).status, 200);
});
