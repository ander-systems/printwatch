// Printwatch – Einrichtung: Admin-Anmeldung, Bambu-Konto (mit E-Mail-Code/2FA), Drucker, Dateien.
const T = JSON.parse(document.body.dataset.i18n || '{}');
const lang = document.documentElement.lang || 'en';
const t = (k) => T[k] ?? k;
const $ = (sel, root = document) => root.querySelector(sel);
const set = (k, v) => document.querySelectorAll(`[data-k="${k}"]`).forEach((el) => { el.textContent = v; });
const form = (name) => $(`[data-form="${name}"]`);

async function api(path, data) {
  const r = await fetch(path, data === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error || `Error ${r.status}`);
  return json;
}

function msg(el, text, error = false) {
  el.textContent = text;
  el.classList.toggle('msg--error', error);
}

/** Formular abschicken: Knopf sperren, Fehler anzeigen */
function onSubmit(name, handler) {
  const f = form(name);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', f);
    const out = $('[data-msg]', f);
    btn.disabled = true;
    msg(out, '');
    try { await handler(Object.fromEntries(new FormData(f)), out); } catch (err) { msg(out, err.message, true); } finally { btn.disabled = false; }
  });
}

let devices = [];

function show(view) {
  document.querySelectorAll('[data-view]').forEach((el) => { el.hidden = el.dataset.view !== view; });
  $('[data-signout]').hidden = view !== 'main';
}

async function load() {
  const s = await api('/api/setup');
  if (s.locked) return show('locked');
  if (!s.loggedIn) { show('login'); $('input', form('login')).focus(); return; }
  show('main');
  const c = s.config;

  // Konto
  $('[data-cloud-on]').hidden = !c.cloud;
  form('cloud').hidden = Boolean(c.cloud);
  if (c.cloud) { form('code').hidden = true; set('email', `${c.cloud.email}${c.cloud.region === 'china' ? ' (China)' : ''}`); }

  // Drucker
  devices = s.devices ?? [];
  const pick = $('[data-devices]');
  const select = $('select', pick);
  pick.hidden = devices.length === 0;
  select.replaceChildren(
    ...devices.map((d) => new Option(`${d.name} · ${d.model} · ${d.online ? t('setup.online') : t('setup.offlineDev')}`, d.serial)),
    new Option(t('setup.manual'), ''),
  );
  select.value = devices.some((d) => d.serial === c.serial) ? c.serial : devices.length && !c.serial ? devices[0].serial : '';
  const f = form('printer');
  f.host.value = c.host ?? '';
  f.name.value = c.name ?? '';
  f.serial.value = c.serial ?? '';
  f.code.value = '';
  syncDevice();
  set('codeHint', c.hasCode ? t('setup.codeKept') : '');
  if (s.cloudError) msg($('[data-msg]', form('cloud')), s.cloudError, true);

  const st = s.status;
  set('connection', st.state === 'offline' ? `${t('pill.offline')} – ${st.reason ?? ''}` : `${t(`pill.${st.state}`)}${st.source ? ` · ${t(`via.${st.source}`)}` : ''}`);
}

/** Drucker aus dem Konto gewählt: Seriennummer übernehmen, Zugangscode kommt aus dem Konto */
function syncDevice() {
  const f = form('printer');
  const d = devices.find((x) => x.serial === f.device.value);
  f.serial.readOnly = Boolean(d);
  if (d) {
    f.serial.value = d.serial;
    if (!f.name.value) f.name.placeholder = d.name;
    if (d.hasCode) set('codeHint', t('setup.codeFromAccount'));
  }
}
form('printer').device.addEventListener('change', syncDevice);

onSubmit('login', async (d) => { await api('/api/setup/login', { password: d.password }); form('login').reset(); await load(); });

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

onSubmit('printer', async (d, out) => {
  await api('/api/setup/printer', { serial: d.serial, host: d.host, code: d.code, name: d.name });
  await load();
  msg(out, t('setup.saved'));
  setTimeout(load, 5000); // Verbindungsstand nach dem ersten Abruf zeigen
});

$('[data-cloud-logout]').addEventListener('click', async () => { await api('/api/setup/cloud/logout', {}); await load(); });
$('[data-signout]').addEventListener('click', async () => { await api('/api/setup/logout', {}); await load(); });

// ---- Dateien ----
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
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'link-danger';
      del.textContent = t('files.delete');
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
