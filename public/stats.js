// Statistik: Kennzahlen, Säulen im Verlauf, Wochentage und häufigste Dateien aus /api/stats.
// Größen laufen über CSS-Variablen (strenge CSP: keine Inline-Styles im HTML).
const T = JSON.parse(document.body.dataset.i18n || '{}');
const lang = document.documentElement.lang || 'en';
const t = (k, v = {}) => (T[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const $ = (s) => document.querySelector(s);
const set = (k, v) => { $(`[data-k="${k}"]`).textContent = v; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const num = (n, digits = 1) => n.toLocaleString(lang, { maximumFractionDigits: digits });
const pct = (n) => (n == null ? '–' : `${n} %`);
const dur = (s) => {
  if (s == null) return '–';
  const m = Math.max(1, Math.round(s / 60));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const KINDS = ['finished', 'failed', 'cancelled'];
const sum = (o) => KINDS.reduce((a, k) => a + o[k], 0);

const LABEL = {
  day: { axis: { day: 'numeric' }, full: { weekday: 'short', day: 'numeric', month: 'long' } },
  month: { axis: { month: 'short' }, full: { month: 'long', year: 'numeric' } },
  year: { axis: { year: 'numeric' }, full: { year: 'numeric' } },
};
/** '2026-12-01' → Text; bewusst ohne Zeitzone */
const date = (day, opts) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(lang, opts); };

/** runde Achsenschritte: höchstens 4 Linien */
function ticks(max, whole) {
  const raw = Math.max(max, whole ? 1 : 0.1) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
  if (whole) step = Math.max(1, Math.round(step));
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}

let data = null;
let measure = 'prints';
let request = 0;

function figures(d) {
  set('st.total', num(d.total));
  set('st.layers', d.layers ? t('st.layers', { n: num(d.layers) }) : '');
  set('st.success', pct(d.successRate));
  set('st.failed', num(d.failed));
  set('st.cancelled', num(d.cancelled));
  set('st.hours', `${num(d.hours)} h`);
  set('st.lost', d.lostHours ? t('st.lost', { h: `${num(d.lostHours)} h` }) : '');
  set('st.use', pct(d.utilization));
  set('st.avg', dur(d.avgS));
  set('st.longest', dur(d.longest?.durationS));
  set('st.longestFile', d.longest?.file ?? '');
}

function chart(d) {
  const value = (b) => b[measure];
  const scale = ticks(Math.max(...d.buckets.map((b) => sum(value(b)))), measure === 'prints');
  const top = scale.at(-1);
  $('[data-grid]').replaceChildren(...scale.map((v) => {
    const line = el('div', 'grid-line');
    line.style.setProperty('--y', v / top);
    line.append(el('span', '', num(v, 2)));
    return line;
  }));
  // Beschriftung: nicht jede Säule, damit nichts überlappt
  const every = d.range === '7d' ? 1 : d.unit === 'day' ? 5 : Math.ceil(d.buckets.length / 12);
  const axis = d.range === '7d' ? { weekday: 'short' } : LABEL[d.unit].axis;
  const n = d.buckets.length;
  $('[data-cols]').dataset.dense = n > 14;
  $('[data-cols]').replaceChildren(...d.buckets.map((b, i) => {
    const col = el('div', 'col');
    const stack = el('div', 'stack');
    for (const k of KINDS) {
      if (!value(b)[k]) continue;
      const seg = el('i', `seg s-${k}`);
      seg.style.setProperty('--v', value(b)[k] / top);
      stack.append(seg);
    }
    const label = el('span', 'x', (n - 1 - i) % every === 0 ? date(b.start, axis) : '');
    col.append(stack, label);
    col.addEventListener('pointerenter', () => tip(b, i, n));
    return col;
  }));
  $('[data-table]').replaceChildren(...d.buckets.filter((b) => sum(b.prints)).reverse().map((b) => {
    const tr = el('tr');
    tr.append(el('td', '', date(b.start, LABEL[d.unit].full)), ...KINDS.map((k) => el('td', '', num(b.prints[k]))), el('td', '', num(sum(b.hours))));
    return tr;
  }));
}

function tip(b, i, n) {
  const box = $('[data-tip]');
  const unit = measure === 'hours' ? ' h' : '';
  box.replaceChildren(el('b', '', date(b.start, LABEL[data.unit].full)), ...KINDS.map((k) => {
    const row = el('span', `tip-row s-${k}`, t(`result.${k}`));
    row.append(el('em', '', num(b[measure][k]) + unit));
    return row;
  }));
  box.style.setProperty('--x', (i + 0.5) / n);
  box.dataset.side = i / n > 0.6 ? 'left' : 'right';
  box.hidden = false;
}
$('[data-chart]').addEventListener('pointerleave', () => { $('[data-tip]').hidden = true; });

function bars(target, rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  $(target).replaceChildren(...rows.map((r) => {
    const li = el('li');
    const name = el('span', 'hb-name', r.name);
    name.title = r.name;
    const track = el('span', 'hb-track');
    const fill = el('i');
    fill.style.setProperty('--v', r.value / max);
    track.append(fill);
    li.append(name, track, el('span', 'hb-value', r.label));
    return li;
  }));
}

function render() {
  const d = data;
  figures(d);
  $('[data-stats-empty]').hidden = d.total > 0;
  $('[data-stats-detail]').hidden = d.total === 0;
  $('[data-tip]').hidden = true;
  if (!d.total) return;
  chart(d);
  // 5. Januar 2026 war ein Montag
  bars('[data-weekdays]', d.weekdays.map((value, i) => ({ name: date(`2026-01-${5 + i}`, { weekday: 'long' }), value, label: num(value) })));
  bars('[data-files]', d.files.map((f) => ({ name: f.file, value: f.prints, label: t('st.times', { n: num(f.prints) }) })));
}

async function load() {
  const id = ++request;
  const range = $('[data-range] input:checked').value;
  try {
    const d = await (await fetch(`/api/stats?range=${range}`, { cache: 'no-store' })).json();
    if (id !== request) return; // inzwischen ein anderer Zeitraum gewählt
    data = d;
    render();
  } catch { /* nächster Versuch beim nächsten Druck oder Umschalten */ }
}

$('[data-range]').addEventListener('change', load);
$('[data-measure]').addEventListener('change', (e) => { measure = e.target.value; if (data?.total) chart(data); });
document.addEventListener('printwatch:history', load);
load();
