// Netzwerksuche: nur Heimnetze, Bambu-Erkennung über das Zertifikat, Modell aus der Seriennummer, Verbindungstest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { privatePrefix, modelFromSerial, probeBambu, scan, testPrinter } from '../src/printer/discover.js';

test('privatePrefix: nur private IPv4-Netze', () => {
  assert.equal(privatePrefix('192.168.1.50'), '192.168.1');
  assert.equal(privatePrefix('10.0.4'), '10.0.4');
  assert.equal(privatePrefix('172.20.0.9'), '172.20.0');
  assert.equal(privatePrefix('172.32.0.9'), null);
  assert.equal(privatePrefix('8.8.8.8'), null);
  assert.equal(privatePrefix('192.168.300.1'), null);
  assert.equal(privatePrefix('printer.local'), null);
});

test('modelFromSerial', () => {
  assert.equal(modelFromSerial('03919A000000001'), 'A1');
  assert.equal(modelFromSerial('0300AA000000001'), 'A1 mini');
  assert.equal(modelFromSerial('01P00A000000001'), 'P1S');
  assert.equal(modelFromSerial('ZZZ'), null);
});

/** TLS-Verbindung zum Schein: meldet das gegebene Zertifikat oder einen Fehler */
const fakeTls = (cert) => () => {
  const s = new EventEmitter();
  s.destroy = () => {};
  s.getPeerCertificate = () => cert;
  setTimeout(() => (cert ? s.emit('secureConnect') : s.emit('error', new Error('ECONNREFUSED'))), 5);
  return s;
};

test('probeBambu erkennt Drucker am Zertifikat, nicht andere MQTT-Server', async () => {
  const hit = await probeBambu('192.168.1.50', { connect: fakeTls({ subject: { CN: '03919A000000001' }, issuer: { CN: 'BBL CA' } }) });
  assert.deepEqual(hit, { host: '192.168.1.50', type: 'bambu', serial: '03919A000000001', model: 'A1' });
  assert.equal(await probeBambu('192.168.1.2', { connect: fakeTls({ subject: { CN: 'homeassistant.local' }, issuer: { CN: "Let's Encrypt" } }) }), null);
  assert.equal(await probeBambu('192.168.1.3', { connect: fakeTls(null) }), null);
  assert.equal(await probeBambu('192.168.1.4', { connect: () => Object.assign(new EventEmitter(), { destroy() {} }), timeout: 30 }), null, 'Zeitüberschreitung');
});

test('scan: nur Heimnetz, sortierte Treffer', async () => {
  await assert.rejects(scan('8.8.8'), /home networks/);
  const probe = async (host) => (host.endsWith('.20') || host.endsWith('.3') ? { host, type: 'bambu', serial: null, model: null } : null);
  const found = await scan('192.168.1', { probes: [probe] });
  assert.deepEqual(found.map((f) => f.host), ['192.168.1.3', '192.168.1.20']);
});

test('testPrinter: LAN und Cloud getrennt, klare Fehlermeldung', async () => {
  const make = (cfg) => ({
    async read() {
      if (cfg.cloud && !cfg.host) return { state: 'idle' };
      throw new Error('Access code rejected – check it on the printer.');
    },
    close() {},
  });
  const r = await testPrinter({ type: 'bambu', host: '192.168.1.50', serial: '03919A000000001', code: 'x', cloud: { token: 't' } }, { make, timeoutMs: 3000 });
  assert.equal(r.cloud.ok, true);
  assert.equal(r.lan.ok, false);
  assert.match(r.lan.message, /Access code rejected/);
  const slow = await testPrinter({ type: 'moonraker', host: 'x' }, { make: () => ({ async read() { throw new Error('Connecting …'); }, close() {} }), timeoutMs: 600 });
  assert.match(slow.lan.message, /No answer/);
});
