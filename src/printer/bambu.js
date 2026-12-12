// Bambu Lab (A1, A1 mini, P1, X1) über die lokale MQTT-Schnittstelle:
// mqtts://<IP>:8883, Benutzer "bblp", Passwort = LAN-Zugangscode, Topic device/<SERIAL>/report.
// A1/P1 senden nur geänderte Felder – hier zusammengeführt. Die Verbindung bleibt offen.
import mqtt from 'mqtt';
import { num, temp } from './status.js';

/** Bambu-Bericht → Status */
export function mapBambu(p) {
  const g = String(p.gcode_state ?? '').toUpperCase();
  const state = g === 'RUNNING' || g === 'PREPARE' || g === 'SLICING' ? 'printing' : g === 'PAUSE' ? 'paused' : 'idle';
  const percent = num(p.mc_percent);
  const remainingMin = num(p.mc_remaining_time);
  const active = state !== 'idle';
  return {
    state,
    file: active ? (p.subtask_name || p.gcode_file || null) : null,
    progress: active && percent != null ? Math.min(1, Math.max(0, percent / 100)) : null,
    layer: active ? { current: num(p.layer_num), total: num(p.total_layer_num) } : { current: null, total: null },
    remainingS: active && remainingMin != null ? remainingMin * 60 : null,
    elapsedS: null,
    temps: { nozzle: temp(p.nozzle_temper, p.nozzle_target_temper), bed: temp(p.bed_temper, p.bed_target_temper) },
    result: g === 'FINISH' ? 'finished' : g === 'FAILED' ? 'failed' : null,
  };
}

/** Verständlicher Grund statt Fehlercode */
export function bambuReason(e) {
  const code = e?.code;
  const msg = String(e?.message ?? '');
  if (code === 5 || /not authori[sz]ed/i.test(msg)) return 'Access code rejected – check PRINTER_CODE on the printer (it changes when LAN mode is toggled).';
  if (code === 4 || /bad user ?name or password/i.test(msg)) return 'Wrong access code – check PRINTER_CODE.';
  if (code === 'ECONNREFUSED') return 'The printer refused the connection on port 8883 – is LAN access enabled?';
  if (['EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT'].includes(code) || /timeout/i.test(msg)) return 'Printer not reachable – is it on and is PRINTER_HOST correct?';
  return msg ? `Connection error: ${msg}` : 'Connection error';
}

const STALE_MS = 5 * 60 * 1000;
const FALLBACK_KEEP_MS = 2 * 60 * 1000;
export const hostOnly = (host) => String(host ?? '').replace(/^\w+:\/\//, '').replace(/[:/].*$/, '');

/** eine MQTT-Verbindung, die die Bambu-Berichte sammelt – für LAN und Cloud gleich */
export function bambuMqtt({ url, username, password, serial, insecure = false, rejected, connect = mqtt.connect }) {
  let state = {};
  let last = 0;
  let reason = 'Connecting …';
  const client = connect(url, {
    username, password,
    rejectUnauthorized: !insecure, // LAN: selbstsigniertes Zertifikat des Druckers
    reconnectPeriod: 15000, connectTimeout: 10000, clientId: `printwatch-${Math.random().toString(16).slice(2, 8)}`,
  });
  client.on('connect', () => {
    reason = null;
    client.options.reconnectPeriod = 15000;
    client.subscribe(`device/${serial}/report`, (err, granted) => {
      if (err || granted?.[0]?.qos === 128) reason = 'Serial number does not match – check the printer selection.';
    });
    client.publish(`device/${serial}/request`, JSON.stringify({ pushing: { sequence_id: '0', command: 'pushall' } }));
  });
  client.on('message', (_t, buf) => {
    try {
      const msg = JSON.parse(buf.toString());
      if (msg?.print && typeof msg.print === 'object') { state = { ...state, ...msg.print }; last = Date.now(); }
    } catch { /* kein JSON – ignorieren */ }
  });
  client.on('error', (e) => {
    reason = (e?.code === 4 || e?.code === 5) && rejected ? rejected : bambuReason(e);
    if (e?.code === 4 || e?.code === 5) client.options.reconnectPeriod = 120000; // abgelehnt: seltener fragen
  });
  client.on('offline', () => { reason ??= 'Connection lost – reconnecting …'; });

  return {
    async read() {
      if (!client.connected) throw new Error(reason ?? 'Connecting …');
      if (Date.now() - last > STALE_MS) throw new Error(reason ?? 'Connected, but the printer sends no data – is it switched on?');
      return mapBambu(state);
    },
    close() { client.end(true); },
  };
}

/**
 * Bambu-Drucker, hybrid:
 * - mit Bambu-Konto: Status über die Cloud (die Bambu-App am Handy bleibt verbunden), LAN springt bei Ausfall ein
 * - ohne Konto: Status direkt über LAN-MQTT
 * Kamera und Dateien laufen immer über das LAN (siehe camera.js, files.js).
 */
export function bambu({ host, serial, code, cloud = null, connect = mqtt.connect }) {
  const ip = hostOnly(host);
  const lanReady = Boolean(ip && serial && code);
  if (!serial) throw new Error(cloud ? 'Bambu account connected – now pick your printer in Setup.' : 'Not set up yet – open Setup to connect your Bambu account or enter the printer’s IP, serial number and access code.');
  if (!cloud && !lanReady) throw new Error('LAN needs the printer’s IP address, serial number and access code – open Setup.');

  const lan = () => bambuMqtt({ url: `mqtts://${ip}:8883`, username: 'bblp', password: code, serial, insecure: true, connect,
    rejected: 'Access code rejected – check it on the printer (it changes when LAN mode is toggled).' });
  if (!cloud) {
    const c = lan();
    return { source: 'lan', async read() { return { ...(await c.read()), source: 'lan' }; }, close: () => c.close() };
  }

  const primary = bambuMqtt({ url: `mqtts://${cloud.mqttHost}:8883`, username: cloud.username, password: cloud.token, serial, connect,
    rejected: 'Bambu login expired – sign in again in Setup.' });
  let fallback = null;
  let cloudOkSince = 0;
  return {
    source: 'cloud',
    async read() {
      try {
        const s = await primary.read();
        cloudOkSince ||= Date.now();
        if (fallback && Date.now() - cloudOkSince > FALLBACK_KEEP_MS) { fallback.close(); fallback = null; }
        return { ...s, source: 'cloud' };
      } catch (e) {
        cloudOkSince = 0;
        if (!lanReady) throw e;
        fallback ??= lan();
        try { return { ...(await fallback.read()), source: 'lan' }; } catch { throw e; }
      }
    },
    close() { primary.close(); fallback?.close(); },
  };
}
