// Printwatch – Live-Werte per Server-Sent Events (/api/events), Verlauf von /api/history.
// Strenge CSP: keine Inline-Styles – Balken über CSS-Variablen (style.setProperty).
const T = JSON.parse(document.body.dataset.i18n || '{}');
const lang = document.documentElement.lang || 'en';
const t = (k) => T[k] ?? k;

const $ = (sel) => document.querySelector(sel);
const set = (k, v) => document.querySelectorAll(`[data-k="${k}"]`).forEach((el) => { if (el.textContent !== v) el.textContent = v; });
const bar = (el, p) => el?.style.setProperty('--p', String(Math.max(0, Math.min(1, p ?? 0))));

const dur = (s) => {
  if (s == null || !isFinite(s)) return '–';
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`;
};
const clock = (ms) => new Date(ms).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
const day = (ms) => new Date(ms).toLocaleString(lang, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const deg = (v) => (v == null ? '–' : `${Math.round(v)}°`);
const DOT = { printing: 'running', paused: 'idle', idle: 'idle', offline: 'error' };

let lastHistoryKey = '';

function render(s) {
  const active = s.state === 'printing' || s.state === 'paused';
  document.title = `${active && s.progress != null ? `${Math.round(s.progress * 100)} % · ` : ''}${s.app} · ${s.printer}`;

  const pill = $('[data-pill]');
  pill.dataset.state = DOT[s.state];
  set('pill', t(`pill.${s.state}`));
  set('headline', t(`state.${s.state}`));
  set('printer', s.printer);
  set('via', s.source ? t(`via.${s.source}`) : '');
  $('[data-setup-link]').hidden = !s.features?.setup;
  camera(s.features ?? {});
  set('lead', s.state === 'offline' ? s.reason || t('lead.offline') : active ? '' : t('lead.idle'));

  $('[data-job]').hidden = !active;
  if (active) {
    set('percent', s.progress != null ? `${Math.round(s.progress * 100)} %` : '–');
    set('file', s.file ?? '');
    bar($('[data-bar]'), s.progress);
    set('layer', s.layer.current != null ? `${s.layer.current}${s.layer.total ? ` / ${s.layer.total}` : ''}` : '–');
    set('remaining', dur(s.remainingS));
    set('eta', s.remainingS != null ? clock(Date.now() + s.remainingS * 1000) : '–');
    const elapsed = s.elapsedS ?? (s.job?.startedAt ? (Date.now() - s.job.startedAt) / 1000 : null);
    set('elapsed', dur(elapsed));
  }

  for (const k of ['nozzle', 'bed']) {
    const tp = s.temps?.[k] ?? {};
    set(k, deg(tp.current));
    set(`${k}Target`, tp.target ? `/ ${deg(tp.target)}` : '');
    bar($(`[data-temp="${k}"]`), tp.target ? tp.current / tp.target : 0);
  }

  set('prints', String(s.stats.prints));
  set('hours', String(s.stats.hours).replace('.', lang === 'de' ? ',' : '.'));
  set('success', s.stats.successRate != null ? `${s.stats.successRate} %` : '–');

  const key = `${s.stats.prints}|${s.stats.last?.finishedAt ?? ''}`;
  if (key !== lastHistoryKey) { lastHistoryKey = key; loadHistory(); }
}

async function loadHistory() {
  try {
    const { jobs } = await (await fetch('/api/history?limit=20', { cache: 'no-store' })).json();
    const table = $('[data-history]');
    $('[data-empty]').hidden = jobs.length > 0;
    table.hidden = jobs.length === 0;
    const body = table.tBodies[0];
    body.replaceChildren(...jobs.map((j) => {
      const tr = document.createElement('tr');
      const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; tr.append(td); return td; };
      cell(j.file ?? '–').title = j.file ?? '';
      cell(day(j.startedAt));
      cell(dur(j.durationS));
      const r = document.createElement('span');
      r.className = `res res--${j.result}`;
      r.textContent = t(`result.${j.result}`);
      cell('').append(r);
      return tr;
    }));
  } catch { /* nächster Versuch beim nächsten Update */ }
}

// Kamera: ein MJPEG-Stream, nur solange die Seite sichtbar ist (der Drucker erlaubt wenige Zuschauer)
let cameraOn = false;
function camera(f) {
  // in „Aussehen“ ausgeblendet → gar nicht erst verbinden (der Drucker erlaubt nur wenige Zuschauer)
  cameraOn = Boolean(f.camera) && !(document.body.dataset.hide || '').split(' ').includes('camera');
  $('[data-camera]').hidden = !cameraOn;
  set('cameraNote', f.cameraNote ?? '');
  syncCamera();
}
function syncCamera() {
  const img = $('[data-camera-img]');
  const want = cameraOn && document.visibilityState === 'visible';
  if (want && !img.getAttribute('src')) img.src = `/api/camera.mjpeg?t=${Date.now()}`;
  if (!want && img.getAttribute('src')) { img.removeAttribute('src'); $('[data-camera-wait]').hidden = false; }
}
$('[data-camera-img]').addEventListener('load', () => { $('[data-camera-wait]').hidden = true; });
$('[data-camera-img]').addEventListener('error', () => {
  const img = $('[data-camera-img]');
  img.removeAttribute('src');
  $('[data-camera-wait]').hidden = false;
  setTimeout(syncCamera, 10000);
});
document.addEventListener('visibilitychange', syncCamera);

// Live-Verbindung; der Browser verbindet sich bei Abbruch selbst neu (retry: 5000)
const es = new EventSource('/api/events');
es.onmessage = (e) => { try { render(JSON.parse(e.data)); } catch { /* ungültig – ignorieren */ } };
es.onerror = () => {
  const pill = $('[data-pill]');
  pill.dataset.state = 'error';
  set('pill', t('connecting'));
};
