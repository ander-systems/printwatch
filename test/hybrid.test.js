import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { bambu } from '../src/printer/bambu.js';
import { usernameFromToken, cloudApi } from '../src/printer/cloud.js';
import { authPacket, parseFrames, cameraSupport } from '../src/printer/camera.js';
import { safePath } from '../src/printer/files.js';

/** Attrappe für mqtt.connect: merkt sich jede Verbindung */
function fakeMqtt() {
  const made = [];
  const connect = (url, opts) => {
    const c = Object.assign(new EventEmitter(), { url, opts, options: { ...opts }, connected: false, subscribe: (_t, cb) => cb(null, [{ qos: 0 }]), publish() {}, end() { c.ended = true; } });
    made.push(c);
    return c;
  };
  const up = (c, print) => { c.connected = true; c.emit('connect'); c.emit('message', 'x', Buffer.from(JSON.stringify({ print }))); };
  return { made, connect, up };
}
const PRINT = { gcode_state: 'RUNNING', mc_percent: 50, subtask_name: 'vase', layer_num: 3, total_layer_num: 9 };

test('Hybrid: Status aus der Cloud, LAN springt ein, wenn die Cloud ausfällt', async () => {
  const m = fakeMqtt();
  const d = bambu({ host: '192.168.1.50', serial: 'SN1', code: '12345678', cloud: { token: 't', username: 'u_1', mqttHost: 'us.mqtt.bambulab.com' }, connect: m.connect });
  assert.equal(m.made.length, 1, 'zuerst nur die Cloud – LAN bleibt frei');
  assert.equal(m.made[0].url, 'mqtts://us.mqtt.bambulab.com:8883');
  assert.equal(m.made[0].opts.username, 'u_1');
  assert.equal(m.made[0].opts.rejectUnauthorized, true, 'Cloud-Zertifikat wird geprüft');
  m.up(m.made[0], PRINT);
  const s = await d.read();
  assert.equal(s.source, 'cloud');
  assert.equal(s.file, 'vase');

  m.made[0].connected = false; // Cloud weg
  await assert.rejects(d.read()); // LAN baut gerade auf
  assert.equal(m.made.length, 2);
  assert.equal(m.made[1].url, 'mqtts://192.168.1.50:8883');
  assert.equal(m.made[1].opts.username, 'bblp');
  m.up(m.made[1], PRINT);
  assert.equal((await d.read()).source, 'lan');
  d.close();
});

test('Hybrid: abgelaufenes Token wird verständlich gemeldet; ohne Konto direkt LAN', async () => {
  const m = fakeMqtt();
  const d = bambu({ serial: 'SN1', cloud: { token: 't', username: 'u_1', mqttHost: 'x' }, connect: m.connect });
  m.made[0].emit('error', Object.assign(new Error('Not authorized'), { code: 5 }));
  await assert.rejects(d.read(), /sign in again/);
  const lan = bambu({ host: '10.0.0.5', serial: 'SN1', code: 'abc12345', connect: m.connect });
  assert.equal(lan.source, 'lan');
  assert.throws(() => bambu({ cloud: { token: 't', username: 'u', mqttHost: 'x' } }), /pick your printer/);
});

test('Cloud: Login mit Token, E-Mail-Code, 2FA-Cookie, Geräteliste', async () => {
  const calls = [];
  const replies = [];
  const fetchFn = async (url, init) => { calls.push({ url, body: init.body && JSON.parse(init.body), headers: init.headers }); return replies.shift(); };
  const api = cloudApi({ fetchFn, version: '1' });

  replies.push(Response.json({ loginType: 'verifyCode' }), Response.json({}));
  assert.deepEqual(await api.login('a@b.de', 'pw'), { next: 'code' });
  assert.equal(calls[1].url, 'https://api.bambulab.com/v1/user-service/user/sendemail/code');
  assert.deepEqual(calls[1].body, { email: 'a@b.de', type: 'codeLogin' });

  replies.push(Response.json({ code: 2 }, { status: 400 }));
  await assert.rejects(api.verifyCode('a@b.de', '000000'), /Wrong code/);
  replies.push(Response.json({ accessToken: 'tok' }));
  assert.deepEqual(await api.verifyCode('a@b.de', ' 123456 '), { token: 'tok' });

  replies.push(new Response(null, { status: 204, headers: { 'set-cookie': 'bbl_csrf_token=c1; Path=/' } }), new Response('{}', { headers: { 'set-cookie': 'token=tfa-tok; Path=/; HttpOnly' } }));
  assert.deepEqual(await api.verifyTfa('key', '654321'), { token: 'tfa-tok' });
  assert.equal(calls.at(-1).headers['x-bbl-csrf-token'], 'c1');

  replies.push(Response.json({ devices: [{ dev_id: 'SN1', name: 'A1', dev_product_name: 'A1', online: true, dev_access_code: '12345678' }] }));
  assert.deepEqual(await api.devices('tok'), [{ serial: 'SN1', name: 'A1', model: 'A1', online: true, status: null, accessCode: '12345678' }]);
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer tok');

  replies.push(new Response('Attention Required! | Cloudflare', { status: 403 }));
  await assert.rejects(api.login('a@b.de', 'pw'), /Cloudflare/);

  const jwt = ['x', Buffer.from(JSON.stringify({ username: 'u_42' })).toString('base64url'), 'y'].join('.');
  assert.equal(usernameFromToken(jwt), 'u_42');
  assert.equal(usernameFromToken('opaque'), null);
});

test('Kamera: Anmeldepaket und Bilder aus dem Datenstrom', () => {
  const p = authPacket('12345678');
  assert.equal(p.length, 80);
  assert.equal(p.readUInt32LE(0), 0x40);
  assert.equal(p.readUInt32LE(4), 0x3000);
  assert.equal(p.subarray(16, 20).toString(), 'bblp');
  assert.equal(p.subarray(48, 56).toString(), '12345678');
  assert.equal(p[56], 0);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const head = Buffer.alloc(16); head.writeUIntLE(jpeg.length, 0, 3); head.writeUInt32LE(1, 8);
  const stream = Buffer.concat([head, jpeg, head, jpeg.subarray(0, 4)]);
  const r = parseFrames(stream);
  assert.equal(r.frames.length, 1);
  assert.deepEqual(r.frames[0], jpeg);
  assert.equal(r.rest.length, 20, 'angefangenes Bild bleibt für später');
  assert.match(cameraSupport('X1 Carbon'), /not supported/);
  assert.equal(cameraSupport('A1 mini'), null);
});

test('Dateien: nur bekannte Ordner und Dateitypen', () => {
  assert.equal(safePath('/cache/vase.3mf'), '/cache/vase.3mf');
  assert.equal(safePath('/timelapse/a.mp4'), '/timelapse/a.mp4');
  for (const bad of ['/etc/passwd', '/cache/../x.3mf', '/cache/sub/x.3mf', '/cache/x.sh', '../x.3mf', '/cache/.hidden.3mf', null, '/cache/a\r\nDELE x.3mf']) assert.equal(safePath(bad), null, String(bad));
});
