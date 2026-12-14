// Drucker im Heimnetz finden und Verbindungen testen – für die Einrichtungsseite.
// Gesucht wird nur in privaten Netzen (192.168.x, 10.x, 172.16–31.x), jeweils die 254 Adressen eines /24.
import tls from 'node:tls';
import { fromConfig } from './index.js';

/** erste drei Teile einer privaten IPv4-Adresse, sonst null */
export function privatePrefix(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?$/.exec(String(ip ?? '').trim());
  if (!m || m.slice(1, 4).some((n) => Number(n) > 255)) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  const ok = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return ok ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

/**
 * Seriennummer → Modell. Bambu kodiert das Modell in den ersten Zeichen der Seriennummer.
 * Nur ein Vorschlag fürs Formular – man kann es dort ändern.
 */
export function modelFromSerial(serial = '') {
  const s = String(serial).toUpperCase();
  const map = { '030': 'A1 mini', '039': 'A1', '01S': 'P1P', '01P': 'P1S', '00M': 'X1C', '03W': 'X1E', '094': 'H2D' };
  return map[s.slice(0, 3)] ?? null;
}

/**
 * Bambu-Drucker antworten auf Port 8883 (MQTT über TLS) mit einem eigenen Zertifikat:
 * Common Name = Seriennummer, ausgestellt von der Bambu-CA. So erkennen wir sie ohne Zugangscode.
 */
export function probeBambu(host, { timeout = 900, connect = tls.connect } = {}) {
  return new Promise((done) => {
    let finished = false;
    const end = (v) => { if (finished) return; finished = true; clearTimeout(timer); sock.destroy(); done(v); };
    const sock = connect({ host, port: 8883, rejectUnauthorized: false });
    const timer = setTimeout(() => end(null), timeout);
    sock.once('secureConnect', () => {
      const cert = sock.getPeerCertificate?.() ?? {};
      const cn = String(cert.subject?.CN ?? '').trim().toUpperCase();
      const issuer = `${cert.issuer?.CN ?? ''} ${cert.issuer?.O ?? ''}`;
      const serial = /^[0-9A-Z]{10,20}$/.test(cn) ? cn : null;
      if (!serial && !/BBL|Bambu/i.test(issuer)) return end(null); // anderer MQTT-Server (z. B. Home Assistant)
      end({ host, type: 'bambu', serial, model: modelFromSerial(serial) });
    });
    sock.once('error', () => end(null));
  });
}

/** Klipper/Moonraker: GET /server/info auf Port 7125 */
export async function probeMoonraker(host, { timeout = 900, fetchFn = fetch } = {}) {
  try {
    const r = await fetchFn(`http://${host}:7125/server/info`, { signal: AbortSignal.timeout(timeout) });
    const j = r.ok ? await r.json() : null;
    return j?.result && 'klippy_state' in j.result ? { host: `${host}:7125`, type: 'moonraker', serial: null, model: null } : null;
  } catch { return null; }
}

/** alle 254 Adressen eines privaten /24 abklopfen, parallel in Gruppen */
export async function scan(prefix, { probes = [probeBambu, probeMoonraker], concurrency = 48 } = {}) {
  if (!privatePrefix(`${prefix}.1`)) throw new Error('Only home networks can be searched (192.168.x.x, 10.x.x.x, 172.16–31.x.x).');
  const hosts = Array.from({ length: 254 }, (_, i) => `${prefix}.${i + 1}`);
  const found = [];
  let next = 0;
  const worker = async () => {
    while (next < hosts.length) {
      const host = hosts[next++];
      for (const probe of probes) {
        const hit = await probe(host).catch(() => null);
        if (hit) { found.push(hit); break; }
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return found.sort((a, b) => Number(a.host.split('.')[3].split(':')[0]) - Number(b.host.split('.')[3].split(':')[0]));
}

const TRANSIENT = /^(Connecting|Connection lost)/;

/** Treiber kurz laufen lassen, bis er Daten liefert oder einen klaren Fehler meldet */
async function tryDriver(cfg, { timeoutMs, make }) {
  const d = make(cfg);
  const start = Date.now();
  let last = 'No answer.';
  try {
    while (Date.now() - start < timeoutMs) {
      try {
        const s = await d.read();
        return { ok: true, state: s.state, message: null };
      } catch (e) {
        last = e?.message || last;
        if (!TRANSIENT.test(last) && Date.now() - start > 1500) break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return { ok: false, state: null, message: TRANSIENT.test(last) ? 'No answer within a few seconds – is the printer on and the IP correct?' : last };
  } finally {
    d.close();
  }
}

/**
 * Verbindung testen, ohne die laufende Einstellung zu ändern.
 * Bambu: LAN und Cloud getrennt, damit man sieht, was genau fehlt.
 */
export async function testPrinter(cfg, { timeoutMs = 10000, make = fromConfig } = {}) {
  const opts = { timeoutMs, make };
  if (cfg.type !== 'bambu') return { lan: await tryDriver(cfg, opts), cloud: null };
  const lanReady = cfg.host && cfg.serial && cfg.code;
  const [lan, cloud] = await Promise.all([
    lanReady ? tryDriver({ ...cfg, cloud: null }, opts) : null,
    cfg.cloud && cfg.serial ? tryDriver({ ...cfg, host: '', code: '' }, opts) : null,
  ]);
  return { lan, cloud };
}
