// Kamera der Bambu A1/P1 über das LAN: TLS auf Port 6000, danach JPEG-Bilder mit 16-Byte-Kopf.
// Funktioniert auch, wenn der Drucker mit der Bambu Cloud verbunden ist (Zugangscode nötig).
// Der Drucker erlaubt nur wenige Zuschauer – deshalb eine Verbindung für alle, und nur solange jemand zusieht.
import tls from 'node:tls';
import { hostOnly } from './bambu.js';

/** 80-Byte-Anmeldung: 0x40, 0x3000, 0, 0, Benutzer (32 Byte), Zugangscode (32 Byte) */
export function authPacket(code) {
  const b = Buffer.alloc(80);
  b.writeUInt32LE(0x40, 0);
  b.writeUInt32LE(0x3000, 4);
  b.write('bblp', 16, 32, 'ascii');
  b.write(String(code), 48, 32, 'ascii');
  return b;
}

/** Bilder aus dem Datenstrom lösen → { frames, rest } */
export function parseFrames(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 16) {
    const size = buf.readUIntLE(off, 3);
    if (size === 0 || size > 8 * 1024 * 1024) return { frames, rest: Buffer.alloc(0), broken: true };
    if (buf.length - off < 16 + size) break;
    const jpeg = buf.subarray(off + 16, off + 16 + size);
    if (jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[size - 2] === 0xff && jpeg[size - 1] === 0xd9) frames.push(Buffer.from(jpeg));
    off += 16 + size;
  }
  return { frames, rest: buf.subarray(off) };
}

export const cameraSupport = (model = '') =>
  /x1|h2/i.test(model) ? 'The camera of this model uses a different protocol and is not supported yet.' : null;

export function bambuCamera({ host, code, port = 6000, connect = tls.connect, idleMs = 15000 }) {
  const ip = hostOnly(host);
  const viewers = new Set();
  let sock = null;
  let buf = Buffer.alloc(0);
  let frame = null;
  let error = null;
  let idle = null;
  let retry = null;
  let failures = 0;

  function start() {
    clearTimeout(idle);
    if (sock || retry) return;
    buf = Buffer.alloc(0);
    let gotData = false;
    sock = connect({ host: ip, port, rejectUnauthorized: false, maxVersion: 'TLSv1.2' }, () => sock?.write(authPacket(code)));
    sock.setTimeout(30000, () => sock?.destroy(new Error('timeout')));
    sock.on('data', (chunk) => {
      gotData = true;
      const r = parseFrames(Buffer.concat([buf, chunk]));
      buf = r.rest;
      for (const f of r.frames) {
        frame = f; error = null; failures = 0;
        for (const v of viewers) v(f);
      }
    });
    sock.on('error', (e) => {
      error = ['ECONNREFUSED', 'EHOSTUNREACH', 'ETIMEDOUT', 'ENETUNREACH'].includes(e.code) || e.message === 'timeout'
        ? 'Camera not reachable – check the printer’s IP address.' : `Camera error: ${e.message}`;
    });
    sock.on('close', () => {
      if (!gotData && !error) error = 'The printer closed the camera connection – check the access code.';
      sock = null;
      if (viewers.size) {
        failures++;
        retry = setTimeout(() => { retry = null; if (viewers.size) start(); }, failures > 10 ? 60000 : 3000);
      }
    });
  }

  function stop() {
    clearTimeout(retry); retry = null;
    sock?.destroy(); sock = null;
    frame = null; // nie ein altes Bild zeigen
  }

  return {
    get error() { return error; },
    /** fn(jpeg) bei jedem neuen Bild; gibt eine Abmelde-Funktion zurück */
    watch(fn) {
      viewers.add(fn);
      if (frame && sock) fn(frame);
      start();
      return () => {
        viewers.delete(fn);
        if (!viewers.size) { clearTimeout(idle); idle = setTimeout(stop, idleMs); }
      };
    },
    /** ein einzelnes aktuelles Bild (wartet bis zu 8 s) */
    snapshot() {
      if (frame && sock) return Promise.resolve(frame);
      return new Promise((resolve, reject) => {
        let done = false;
        let off = null;
        const finish = (fn) => { if (done) return; done = true; clearTimeout(t); queueMicrotask(() => off?.()); fn(); };
        const t = setTimeout(() => finish(() => reject(new Error(error ?? 'No camera image within 8 s.'))), 8000);
        off = this.watch((f) => finish(() => resolve(f)));
      });
    },
    get viewers() { return viewers.size; },
    close() { viewers.clear(); clearTimeout(idle); stop(); },
  };
}
