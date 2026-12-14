// Printwatch – Einrichtung: Admin-Anmeldung, Drucker (Typ, Suche im Netz, Test), Bambu-Konto, Aussehen, Dateien.
const T = JSON.parse(document.body.dataset.i18n || '{}');
const lang = document.documentElement.lang || 'en';
const t = (k) => T[k] ?? k;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const set = (k, v) => $$(`[data-k="${k}"]`).forEach((el) => { el.textContent = v; });
const form = (name) => $(`[data-form="${name}"]`);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

async function api(path, data) {
  const r = await fetch(path, data === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error || `Error ${r.status}`);
  return json;
}

function msg(out, text, error = false) {
  out.textContent = text;
  out.classList.toggle('msg--error', error);
}

/** Formular abschicken: Knopf sperren, Fehler anzeigen */
function onSubmit(name, handler) {
  const f = form(name);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', f);
    const out = $(':scope > .actions [data-msg], :scope [data-msg]', f);
    btn.disabled = true;
    msg(out, '');
    try { await handler(Object.fromEntries(new FormData(f)), out); } catch (err) { msg(out, err.message, true); } finally { btn.disabled = false; }
  });
}

function show(view) {
  $$('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== view; });
  $('[data-signout]').hidden = view !== 'main';
}

// ---------- Drucker ----------
const pf = form('printer');
let state = null; // letzte Antwort von /api/setup

/** Felder und Karten je nach Druckertyp zeigen */
function applyType(type) {
  $$('[data-only]').forEach((e) => { e.hidden = e.dataset.only !== type; });
  $$('[data-not]').forEach((e) => { e.hidden = e.dataset.not === type; });
  pf.host.placeholder = type === 'moonraker' ? '192.168.1.60:7125' : '192.168.1.50';
  pf.name.placeholder = type === 'moonraker' ? 'Klipper' : type === 'demo' ? 'Demo' : `Bambu Lab ${pf.model.value || ''}`.trim();
  $('[data-test]').hidden = true;
  $('[data-found]').replaceChildren();
  msg($('[data-scan-msg]'), '');
}
pf.addEventListener('change', (e) => {
  if (e.target.name === 'type') applyType(e.target.value);
  if (e.target.name === 'model') applyType(pf.type.value);
});

const typeName = (p) => (p.type === 'moonraker' ? 'Klipper' : `Bambu Lab${p.model ? ` ${p.model}` : ''}`);

/** Treffer (aus der Suche oder dem Konto) als Kachel mit „Übernehmen“ */
function printerTile(p, { sub, onUse, active }) {
  const tile = el('div', 'found-item');
  const text = el('div', 'found-text');
  text.append(el('b', null, p.name || typeName(p)), el('span', 'mono', sub));
  const btn = el('button', `btn ${active ? '' : 'btn--ghost'} btn--sm`, active ? t('setup.inUse') : t('setup.use'));
  btn.type = 'button';
  btn.addEventListener('click', () => {
    onUse();
    $$('.found-item .btn', tile.parentElement).forEach((b) => { b.textContent = t('setup.use'); b.classList.add('btn--ghost'); });
    btn.textContent = t('setup.inUse');
    btn.classList.remove('btn--ghost');
  });
  tile.append(text, btn);
  return tile;
}

function usePrinter(p) {
  pf.type.value = p.type;
  applyType(p.type);
  if (p.host) pf.host.value = p.host;
  if (p.serial) pf.serial.value = p.serial;
  if (p.model) pf.model.value = p.model;
  if (p.name && !pf.name.value) pf.name.value = p.name;
  if (p.hasCode) set('codeHint', t('setup.codeFromAccount'));
  (p.type === 'bambu' && !p.hasCode && !state?.config.hasCode ? pf.code : pf.host).focus();
}

$('[data-scan]').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const out = $('[data-scan-msg]');
  const list = $('[data-found]');
  btn.disabled = true;
  list.replaceChildren();
  msg(out, t('setup.searching'));
  try {
    const r = await api('/api/setup/scan', { subnet: pf.subnet.value || pf.subnet.placeholder });
    pf.subnet.value = r.subnet;
    msg(out, r.printers.length ? t('setup.foundSome') : t('setup.foundNone'));
    list.replaceChildren(...r.printers.map((p) => printerTile(p, {
      sub: [p.host, p.serial].filter(Boolean).join(' · '),
      active: p.host === pf.host.value,
      onUse: () => usePrinter(p),
    })));
  } catch (err) {
    msg(out, err.message, true);
  } finally {
    btn.disabled = false;
  }
});

const printerData = () => {
  const d = Object.fromEntries(new FormData(pf));
  return { type: d.type, host: d.host, name: d.name, model: d.model, serial: d.serial, code: d.code, apiKey: d.apiKey };
};

$('[data-test-run]').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const box = $('[data-test]');
  btn.disabled = true;
  box.hidden = false;
  box.replaceChildren(el('p', 'muted', t('setup.testing')));
  try {
    const r = await api('/api/setup/test', printerData());
    const rows = [['lan', r.lan], ['cloud', r.cloud]].filter(([, v]) => v);
    box.replaceChildren(...rows.map(([k, v]) => {
      const row = el('div', `test-row ${v.ok ? 'test-row--ok' : 'test-row--bad'}`);
      row.append(el('span', 'dot'), el('b', null, pf.type.value === 'bambu' ? t(`setup.test.${k}`) : t('setup.connection')), el('span', null, v.ok ? `${t('setup.test.ok')} · ${t(`pill.${v.state}`)}` : v.message));
      return row;
    }));
    if (!rows.length) box.replaceChildren(el('p', 'msg msg--error', t('lead.offline')));
  } catch (err) {
    box.replaceChildren(el('p', 'msg msg--error', err.message));
  } finally {
    btn.disabled = false;
  }
});

onSubmit('printer', async (_d, out) => {
  await api('/api/setup/printer', printerData());
  await load();
  msg(out, t('setup.saved'));
  setTimeout(() => load().catch(() => {}), 5000); // Verbindungsstand nach dem ersten Abruf zeigen
});

function renderPrinter(s) {
  const c = s.config;
  const o = s.options;
  pf.model.replaceChildren(new Option(t('setup.modelUnknown'), ''), ...o.models.map((m) => new Option(m, m)));
  for (const r of pf.querySelectorAll('input[name="type"]')) r.checked = r.value === c.type;
  pf.host.value = c.host ?? '';
  pf.name.value = c.name ?? '';
  pf.model.value = c.model ?? '';
  pf.serial.value = c.serial ?? '';
  pf.code.value = '';
  pf.apiKey.value = '';
  if (o.subnet) pf.subnet.placeholder = o.subnet;
  applyType(c.type);
  set('codeHint', c.hasCode ? t('setup.codeKept') : '');
  set('apiKeyHint', c.hasApiKey ? t('setup.apiKeyKept') : t('setup.apiKeyHint'));

  const st = s.status;
  $('[data-conn]').dataset.state = st.state === 'offline' ? 'error' : st.state === 'printing' ? 'running' : 'idle';
  set('connection', st.state === 'offline' ? `${t('pill.offline')} – ${st.reason ?? ''}` : `${t(`pill.${st.state}`)}${st.source ? ` · ${t(`via.${st.source}`)}` : ''}`);
}

// ---------- Bambu-Konto ----------
function renderAccount(s) {
  const c = s.config;
  $('[data-cloud-on]').hidden = !c.cloud;
  form('cloud').hidden = Boolean(c.cloud);
  if (c.cloud) { form('code').hidden = true; set('email', `${c.cloud.email}${c.cloud.region === 'china' ? ' (China)' : ''}`); }
  const devices = s.devices ?? [];
  const list = $('[data-devices]');
  list.replaceChildren(...(devices.length ? [el('p', 'hint', t('setup.fromAccount'))] : []), ...devices.map((d) => printerTile(
    { ...d, type: 'bambu' },
    {
      sub: `${d.model} · ${d.online ? t('setup.online') : t('setup.offlineDev')}`,
      active: d.serial === c.serial,
      onUse: () => { usePrinter({ ...d, type: 'bambu' }); pf.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    },
  )));
  if (s.cloudError) msg($('[data-msg]', form('cloud')), s.cloudError, true);
}

onSubmit('cloud', async (d) => {
  const r = await api('/api/setup/cloud/login', d);
  form('cloud').password.value = '';
  if (r.next) {
    set('codeText', r.next === 'tfa' ? t('setup.tfa') : t('setup.codeSent'));
    form('cloud').hidden = true;
    form('code').hidden = false;
    $('input', form('code')).focus();
    return;
  }
  await load();
});

onSubmit('code', async (d) => {
  await api('/api/setup/cloud/code', { code: d.code });
  form('code').reset();
  await load();
});

$('[data-cloud-logout]').addEventListener('click', async () => { await api('/api/setup/cloud/logout', {}); await load(); });

// ---------- Aussehen (mit Vorschau auf dieser Seite) ----------
const lf = form('look');
const html = document.documentElement;

function preview() {
  const d = new FormData(lf);
  html.dataset.accent = d.get('accent') || 'blue';
  html.dataset.theme = d.get('theme') || 'dark';
}
lf.addEventListener('change', preview);

function renderLook(look, sections) {
  lf.title.value = look.title;
  lf.lang.value = look.lang;
  for (const r of lf.querySelectorAll('input[name="accent"]')) r.checked = r.value === look.accent;
  for (const r of lf.querySelectorAll('input[name="theme"]')) r.checked = r.value === look.theme;
  for (const c of lf.querySelectorAll('input[name="show"]')) c.checked = !look.hide.includes(c.value);
  lf.dataset.sections = sections.join(' ');
  preview();
}

onSubmit('look', async (_d, out) => {
  const d = new FormData(lf);
  const shown = d.getAll('show');
  const hide = lf.dataset.sections.split(' ').filter((s) => !shown.includes(s));
  await api('/api/setup/look', { title: d.get('title'), lang: d.get('lang'), accent: d.get('accent'), theme: d.get('theme'), hide });
  msg(out, t('look.saved'));
});

// ---------- Laden ----------
async function load() {
  const s = await api('/api/setup');
  if (s.locked) return show('locked');
  if (!s.loggedIn) { show('login'); $('input', form('login')).focus(); return; }
  state = s;
  show('main');
  renderPrinter(s);
  renderAccount(s);
  renderLook(s.config.look, s.options.sections);
}

onSubmit('login', async (d) => { await api('/api/setup/login', { password: d.password }); form('login').reset(); await load(); });
$('[data-signout]').addEventListener('click', async () => { await api('/api/setup/logout', {}); await load(); });

// ---------- Dateien ----------
const size = (b) => (b == null ? '–' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const date = (ms) => (ms ? new Date(ms).toLocaleString(lang, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');

async function loadFiles() {
  const btn = $('[data-files-load]');
  const out = $('[data-files-msg]');
  const table = $('[data-files]');
  btn.disabled = true;
  msg(out, t('connecting'));
  try {
    const { files } = await api('/api/files');
    msg(out, files.length ? '' : t('files.empty'));
    table.hidden = files.length === 0;
    table.tBodies[0].replaceChildren(...files.map((f) => {
      const tr = document.createElement('tr');
      const td = (text) => { const c = document.createElement('td'); c.textContent = text; tr.append(c); return c; };
      td(f.path).title = f.path;
      td(size(f.size));
      td(date(f.modifiedAt));
      const actions = td('');
      actions.className = 'file-actions';
      const a = document.createElement('a');
      a.href = `/api/files/download?path=${encodeURIComponent(f.path)}`;
      a.textContent = t('files.download');
      const del = el('button', 'link-danger', t('files.delete'));
      del.type = 'button';
      del.addEventListener('click', async () => {
        if (!confirm(`${t('files.confirm')}\n\n${f.path}`)) return;
        del.disabled = true;
        try { await api('/api/files/delete', { path: f.path }); tr.remove(); } catch (e) { msg(out, e.message, true); del.disabled = false; }
      });
      actions.append(a, del);
      return tr;
    }));
  } catch (e) {
    msg(out, e.message, true);
  } finally {
    btn.disabled = false;
  }
}
$('[data-files-load]').addEventListener('click', loadFiles);

load().catch((e) => { show('login'); msg($('[data-msg]', form('login')), e.message, true); });
