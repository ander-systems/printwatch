// Printwatch – Live-Dashboard für den 3D-Drucker. Aufbau nach dem ander.systems Blueprint:
// Port 8080, Daten nur in /data. Verbindungen nach außen: der Drucker im LAN und – nur wenn eingerichtet – die Bambu Cloud.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromConfig, defaultName } from './printer/index.js';
import { offline } from './printer/status.js';
import { cloudApi, CloudError } from './printer/cloud.js';
import { bambuCamera, cameraSupport } from './printer/camera.js';
import { bambuFiles, safePath } from './printer/files.js';
import { Tracker } from './tracker.js';
import { RANGES, csv, report } from './stats.js';
import { Config, MODELS, SECTIONS, TYPES as PRINTER_TYPES } from './config.js';
import { privatePrefix, scan, testPrinter, modelFromSerial } from './printer/discover.js';
import { auth as makeAuth, sameOrigin } from './auth.js';
import { TEXTS, pickLang } from './i18n.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const PORT = 8080;
const POLL_MS = Number(process.env.POLL_MS) || 2000;
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
const NAME = process.env.APP_TITLE?.trim() || pkg.displayName || pkg.name;
/** Titel aus „Aussehen“ – sonst der App-Name */
const title = () => config.look().title || NAME;
const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || '').replace(/\/$/, '');
const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

// ---- Zustand ----
const tracker = await new Tracker(DATA).load();
const config = await new Config(DATA).load();
const auth = makeAuth();
let cfg, driver, camera, files, printerName, cameraNote;
let status = offline('Connecting …');
let lastJson = '';
const clients = new Set();

/** nach jeder Änderung an der Einrichtung: Treiber, Kamera und Dateien neu aufbauen */
function setup() {
  driver?.close();
  camera?.close();
  cfg = config.effective();
  driver = fromConfig(cfg);
  printerName = defaultName(cfg);
  const lan = cfg.type === 'bambu' && cfg.host && cfg.code;
  cameraNote = cfg.type !== 'bambu' ? null : !lan ? 'For the camera, add the printer’s IP address and access code in Setup.' : cameraSupport(cfg.model);
  camera = lan && !cameraNote ? bambuCamera({ host: cfg.host, code: cfg.code }) : null;
  files = lan ? bambuFiles({ host: cfg.host, code: cfg.code }) : null;
  status = offline('Connecting …');
  log(`Drucker: ${printerName} (${cfg.type}${cfg.type === 'bambu' ? `, Status über ${cfg.cloud ? 'Bambu Cloud + LAN als Ersatz' : 'LAN'}` : ''}${camera ? ', Kamera' : ''}${files ? ', Dateien' : ''})`);
}
setup();

const snapshot = () => ({
  app: title(), version: pkg.version, printer: printerName, ...status, job: tracker.current, stats: tracker.stats(),
  features: { type: cfg.type, camera: Boolean(camera), cameraNote, setup: auth.enabled },
});

async function poll() {
  try {
    status = { source: null, ...(await driver.read()), reason: null };
  } catch (e) {
    status = offline(e?.message || 'Printer not reachable.');
  }
  const finished = await tracker.observe(status).catch(() => false);
  const json = JSON.stringify(snapshot());
  if (json !== lastJson || finished) {
    lastJson = json;
    for (const res of clients) res.write(`data: ${json}\n\n`);
  }
}
let polling = false;
const timer = setInterval(async () => {
  if (polling) return;
  polling = true;
  await poll().finally(() => (polling = false));
}, POLL_MS);
poll();

// ---- Bambu-Konto ----
let deviceCache = { at: 0, list: null };
async function cloudDevices(force = false) {
  const c = config.effective().cloud;
  if (!c) return [];
  if (!force && deviceCache.list && Date.now() - deviceCache.at < 60000) return deviceCache.list;
  deviceCache = { at: Date.now(), list: await cloudApi({ region: c.region, version: pkg.version }).devices(c.token) };
  return deviceCache.list;
}
const deviceView = (list) => list.map(({ accessCode, ...d }) => ({ ...d, hasCode: Boolean(accessCode) }));

/** Anmeldung geschafft: Token speichern, bei genau einem Drucker diesen gleich übernehmen */
async function cloudConnected(api, email, token) {
  const username = await api.username(token);
  await config.save({ cloud: { token, username, region: api.region, email } });
  const list = await cloudDevices(true);
  const current = config.effective();
  if (list.length === 1 && (!current.serial || current.serial === list[0].serial)) {
    const d = list[0];
    await config.save({ printer: { serial: d.serial, model: d.model, name: current.name || d.name, ...(d.accessCode ? { code: d.accessCode } : {}) } });
  }
  setup();
  return { done: true, devices: deviceView(list) };
}

// ---- HTTP ----
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, { ...HEADERS, 'Content-Type': type, ...extra });
  res.end(body);
}
const json = (res, value, code = 200, extra = {}) => send(res, code, JSON.stringify(value), 'application/json', { 'Cache-Control': 'no-store', ...extra });
const fail = (res, code, error) => json(res, { error }, code);

async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Invalid JSON.'), { status: 400 }); }
}

/** HTML-Seite mit Sprache, Namen und Texten füllen */
async function page(file, lang) {
  const t = TEXTS[lang];
  const look = config.look();
  const html = await readFile(join(PUBLIC, file), 'utf8');
  return html
    .replaceAll('{{lang}}', lang)
    .replaceAll('{{theme}}', look.theme)
    .replaceAll('{{accent}}', look.accent)
    .replaceAll('{{hide}}', look.hide.join(' '))
    .replaceAll('{{colorScheme}}', look.theme === 'auto' ? 'dark light' : look.theme)
    .replaceAll('{{themeColor}}', look.theme === 'light' ? '#F4F5F7' : '#15181D')
    .replaceAll('{{name}}', esc(title()))
    .replaceAll('{{printer}}', esc(printerName))
    .replaceAll('{{version}}', esc(pkg.version))
    .replaceAll('{{i18n}}', esc(JSON.stringify(t)))
    .replace(/\{\{t\.([\w.]+)\}\}/g, (_, k) => esc(t[k] ?? k));
}

const SERIAL = /^[A-Z0-9]{6,32}$/i;
const HOST = /^[\w.-]{1,253}(:\d{1,5})?$/;
const CODE = /^[\w]{4,32}$/;
const API_KEY = /^[\w-]{8,128}$/;
let scanning = false;

/** Vorschlag fürs Suchen: das Netz, über das die Seite gerade aufgerufen wird, sonst das des Druckers */
const subnetHint = (req) => privatePrefix(String(req.headers.host ?? '').replace(/:\d+$/, '')) ?? privatePrefix(config.effective().host.replace(/:\d+$/, ''));

/** Einrichtung: alles unter /api/setup außer status und login braucht die Anmeldung */
async function setupApi(req, res, path) {
  const session = auth.session(req);
  if (req.method === 'GET' && path === '/api/setup') {
    if (!session) return json(res, { locked: !auth.enabled, loggedIn: false });
    let devices = null;
    let cloudError = null;
    if (config.effective().cloud) {
      try { devices = deviceView(await cloudDevices()); } catch (e) { cloudError = e.message; }
    }
    return json(res, {
      locked: false, loggedIn: true, config: config.view(), devices, cloudError,
      status: { state: status.state, source: status.source ?? null, reason: status.reason ?? null },
      options: { types: PRINTER_TYPES, models: MODELS, sections: SECTIONS, subnet: subnetHint(req) },
    });
  }
  if (req.method !== 'POST') return fail(res, 405, 'Method not allowed.');
  if (!sameOrigin(req)) return fail(res, 403, 'Request from another site refused.');
  const b = await body(req);

  if (path === '/api/setup/login') {
    const r = auth.login(b.password, req.socket.remoteAddress);
    return r.cookie ? json(res, { ok: true }, 200, { 'Set-Cookie': r.cookie }) : fail(res, r.status, r.error);
  }
  if (path === '/api/setup/logout') return json(res, { ok: true }, 200, { 'Set-Cookie': auth.logout(req) });
  if (!session) return fail(res, 401, 'Please sign in first.');

  try {
    switch (path) {
      case '/api/setup/cloud/login': {
        const email = String(b.email ?? '').trim();
        if (!email || !b.password) return fail(res, 400, 'Email and password are required.');
        const api = cloudApi({ region: b.region, version: pkg.version });
        const r = await api.login(email, String(b.password));
        if (r.token) return json(res, await cloudConnected(api, email, r.token));
        session.pending = { email, region: api.region, tfaKey: r.tfaKey ?? null };
        return json(res, { next: r.next });
      }
      case '/api/setup/cloud/code': {
        const p = session.pending;
        if (!p) return fail(res, 400, 'Start the sign-in again.');
        const api = cloudApi({ region: p.region, version: pkg.version });
        const r = p.tfaKey ? await api.verifyTfa(p.tfaKey, b.code) : await api.verifyCode(p.email, b.code);
        session.pending = null;
        return json(res, await cloudConnected(api, p.email, r.token));
      }
      case '/api/setup/cloud/logout':
        await config.save({ cloud: null });
        deviceCache = { at: 0, list: null };
        setup();
        return json(res, { ok: true });
      case '/api/setup/printer':
      case '/api/setup/test': {
        const p = await printerInput(b);
        if (p.error) return fail(res, 400, p.error);
        if (path === '/api/setup/test') {
          const current = config.effective();
          const cfg = { ...current, ...p.value, code: p.value.code || current.code, apiKey: p.value.apiKey || current.apiKey };
          return json(res, await testPrinter(cfg));
        }
        await config.save({ printer: p.value });
        setup();
        return json(res, { ok: true, config: config.view() });
      }
      case '/api/setup/scan': {
        // „192.168.1“, „192.168.1.x“ oder eine ganze Adresse – gesucht wird immer im /24
        const prefix = privatePrefix(String(b.subnet ?? '').trim().split('.').slice(0, 3).join('.'));
        if (!prefix) return fail(res, 400, 'Enter your home network like 192.168.1 – only home networks can be searched.');
        if (scanning) return fail(res, 409, 'A search is already running.');
        scanning = true;
        try { return json(res, { subnet: prefix, printers: await scan(prefix) }); } finally { scanning = false; }
      }
      case '/api/setup/look': {
        const hide = Array.isArray(b.hide) ? b.hide.map(String) : [];
        await config.save({ look: { title: String(b.title ?? ''), accent: b.accent, theme: b.theme, lang: b.lang, hide } });
        lastJson = '';
        return json(res, { ok: true, config: config.view() });
      }
    }
  } catch (e) {
    if (e instanceof CloudError) return fail(res, 400, e.message);
    throw e;
  }
  return fail(res, 404, 'Not found.');
}

/** Formular „Drucker“ prüfen; leere Geheimnisse bedeuten „behalten“ */
async function printerInput(b) {
  const type = PRINTER_TYPES.includes(b.type) ? b.type : config.effective().type;
  const serial = String(b.serial ?? '').trim().toUpperCase();
  const host = String(b.host ?? '').trim();
  let code = String(b.code ?? '').trim();
  const apiKey = String(b.apiKey ?? '').trim();
  const name = String(b.name ?? '').trim().slice(0, 60);
  let model = MODELS.includes(b.model) ? b.model : '';
  if (host && !HOST.test(host)) return { error: 'Enter the IP address like 192.168.1.50.' };
  if (type === 'bambu') {
    if (serial && !SERIAL.test(serial)) return { error: 'The serial number looks wrong – it has 15 letters and digits.' };
    if (code && !CODE.test(code)) return { error: 'The access code looks wrong – it has 8 characters.' };
    const device = (await cloudDevices().catch(() => [])).find((d) => d.serial === serial);
    if (device) { model ||= device.model; if (!code && device.accessCode) code = device.accessCode; }
    model ||= modelFromSerial(serial) ?? '';
  }
  if (type === 'moonraker' && apiKey && !API_KEY.test(apiKey)) return { error: 'The API key looks wrong.' };
  return { value: { type, serial: type === 'bambu' ? serial : '', host, name, model: type === 'bambu' ? model : '', ...(code ? { code } : {}), ...(apiKey ? { apiKey } : {}) } };
}

/** Dateien auf dem Drucker – nur angemeldet */
async function filesApi(req, res, url) {
  if (!auth.session(req)) return fail(res, 401, 'Please sign in first.');
  if (!files) return fail(res, 409, 'Files need the printer’s IP address and access code – add them in Setup.');
  if (req.method === 'GET' && url.pathname === '/api/files') {
    try { return json(res, { files: await files.list() }); } catch (e) { return fail(res, 502, e.message); }
  }
  if (req.method === 'GET' && url.pathname === '/api/files/download') {
    const path = safePath(url.searchParams.get('path'));
    if (!path) return fail(res, 400, 'Invalid file.');
    const name = path.split('/').pop();
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store' });
    try { await files.download(path, res); res.end(); } catch { res.destroy(); }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/files/delete') {
    if (!sameOrigin(req)) return fail(res, 403, 'Request from another site refused.');
    const path = safePath((await body(req)).path);
    if (!path) return fail(res, 400, 'Invalid file.');
    try { await files.remove(path); return json(res, { ok: true }); } catch (e) { return fail(res, 502, e.message); }
  }
  return fail(res, 404, 'Not found.');
}

let streams = 0;
function cameraStream(req, res) {
  if (!camera) return fail(res, 404, cameraNote ?? 'No camera.');
  if (streams >= 6) return fail(res, 503, 'Too many camera viewers.');
  streams++;
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-store', Connection: 'close' });
  const off = camera.watch((jpeg) => {
    res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
    res.write(jpeg);
    res.write('\r\n');
  });
  req.on('close', () => { streams--; off(); });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/setup')) return await setupApi(req, res, url.pathname);
    if (url.pathname.startsWith('/api/files')) return await filesApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed.');

    switch (url.pathname) {
      case '/healthz':
        return send(res, 200, 'ok', undefined, { 'Cache-Control': 'no-store' });
      case '/api/status':
        return json(res, snapshot());
      case '/api/history':
        return json(res, { jobs: tracker.jobs.slice(0, Math.min(500, Number(url.searchParams.get('limit')) || 50)) });
      case '/api/history.csv':
        return send(res, 200, req.method === 'HEAD' ? '' : csv(tracker.jobs), 'text/csv; charset=utf-8', { 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="printwatch.csv"' });
      case '/api/stats': {
        const range = url.searchParams.get('range');
        return json(res, report(tracker.jobs, RANGES.includes(range) ? range : '30d'));
      }
      case '/api/public': {
        // Kurzfassung für die eigene Website: ohne Dateinamen, ohne Kamera, ohne Grund für offline
        const { state, progress, layer, remainingS } = status;
        const s = tracker.stats();
        return json(res, { state, progress, layer, remainingS, stats: { prints: s.prints, hours: s.hours } }, 200, PUBLIC_ORIGIN ? { 'Access-Control-Allow-Origin': PUBLIC_ORIGIN, Vary: 'Origin' } : {});
      }
      case '/api/camera.mjpeg':
        return cameraStream(req, res);
      case '/api/camera.jpg':
        if (!camera) return fail(res, 404, cameraNote ?? 'No camera.');
        try { return send(res, 200, await camera.snapshot(), 'image/jpeg', { 'Cache-Control': 'no-store' }); } catch (e) { return fail(res, 504, e.message); }
      case '/api/events': {
        if (clients.size >= 50) return send(res, 503, 'Too many open dashboards.');
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 5000\ndata: ${JSON.stringify(snapshot())}\n\n`);
        clients.add(res);
        const beat = setInterval(() => res.write(': \n\n'), 25000);
        req.on('close', () => { clearInterval(beat); clients.delete(res); });
        return;
      }
      case '/':
      case '/index.html':
      case '/setup': {
        const forced = config.look().lang;
        const lang = forced === 'auto' ? pickLang(req.headers['accept-language']) : forced;
        const file = url.pathname === '/setup' ? 'setup.html' : 'index.html';
        return send(res, 200, req.method === 'HEAD' ? '' : await page(file, lang), TYPES['.html'], { 'Cache-Control': 'no-cache', 'Content-Language': lang });
      }
    }

    // statische Dateien – nie außerhalb von public/, HTML-Vorlagen nur über die Routen oben
    let path;
    try { path = normalize(join(PUBLIC, decodeURIComponent(url.pathname))); } catch { return send(res, 400, 'Bad request.'); }
    if (!path.startsWith(PUBLIC + sep) || path.endsWith('.html')) return send(res, 404, 'Not found.');
    try {
      const data = await readFile(path);
      return send(res, 200, req.method === 'HEAD' ? '' : data, TYPES[extname(path)] ?? 'application/octet-stream', {
        'Cache-Control': path.includes(`${sep}fonts${sep}`) ? 'public, max-age=2592000, immutable' : 'no-cache',
      });
    } catch {
      return send(res, 404, 'Not found.');
    }
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e.status) return fail(res, e.status, e.message);
    log(`Fehler: ${e.stack || e}`);
    return fail(res, 500, 'Something went wrong.');
  }
});

server.listen(PORT, () => log(`${title()} ${pkg.version} läuft auf Port ${PORT}${auth.enabled ? '' : ' – Einrichtung gesperrt (ADMIN_PASSWORD fehlt)'}`));
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    clearInterval(timer);
    driver.close();
    camera?.close();
    for (const c of clients) c.end();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
