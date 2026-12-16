// Punkteraster im Hintergrund. Der Punkt unter dem Mauszeiger wird am größten, die Nachbarn gehen weich auf normal zurück.
// Startet von selbst: <script type="module" src="dots.js"></script>, Farbe über --dots in ander.css.
// Gezeichnet wird nur, solange sich etwas bewegt, und nur rund um den Zeiger.
const GAP = 28; // Abstand der Punkte
const REST = 1; // Radius in Ruhe
const PEAK = 4.5; // Radius direkt unter dem Zeiger
const REACH = 150; // so weit wirkt der Zeiger
const REST_ALPHA = 0.3;
const PEAK_ALPHA = 0.85;

const canvas = document.createElement('canvas');
canvas.className = 'dots';
canvas.setAttribute('aria-hidden', 'true');
document.body.prepend(canvas);
const ctx = canvas.getContext('2d');

let w = 0, h = 0, color = '#B4BCC7';
let x = 0, y = 0, power = 0; // gezeichneter Stand
let tx = 0, ty = 0, target = 0; // Ziel: Zeiger
let frame = 0, last = 0;
let dirty = null; // zuletzt vergrößerter Bereich (in Rasterfeldern)

/** Rasterfelder [i0, j0, i1, j1] neu zeichnen – jeder Punkt liegt mittig und ganz in seinem Feld */
function paint([i0, j0, i1, j1]) {
  ctx.clearRect(i0 * GAP, j0 * GAP, (i1 - i0 + 1) * GAP, (j1 - j0 + 1) * GAP);
  ctx.fillStyle = color;
  ctx.globalAlpha = REST_ALPHA;
  ctx.beginPath();
  const near = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const px = (i + 0.5) * GAP, py = (j + 0.5) * GAP;
    const d = power ? Math.hypot(px - x, py - y) / REACH : 1;
    if (d < 1) { near.push([px, py, power * (1 - d * d) ** 2]); continue; }
    ctx.moveTo(px + REST, py);
    ctx.arc(px, py, REST, 0, Math.PI * 2);
  }
  ctx.fill();
  for (const [px, py, f] of near) {
    ctx.globalAlpha = REST_ALPHA + (PEAK_ALPHA - REST_ALPHA) * f;
    ctx.beginPath();
    ctx.arc(px, py, REST + (PEAK - REST) * f, 0, Math.PI * 2);
    ctx.fill();
  }
}
const all = () => [0, 0, Math.ceil(w / GAP), Math.ceil(h / GAP)];
const around = () => [Math.max(0, Math.floor((x - REACH) / GAP)), Math.max(0, Math.floor((y - REACH) / GAP)), Math.min(Math.ceil(w / GAP), Math.floor((x + REACH) / GAP)), Math.min(Math.ceil(h / GAP), Math.floor((y + REACH) / GAP))];

function step(now) {
  const k = 1 - Math.exp(-Math.min(64, now - last) / 70); // gleich schnell bei 60 und 120 Hz
  last = now;
  x += (tx - x) * k;
  y += (ty - y) * k;
  power += (target - power) * k;
  const still = Math.abs(target - power) < 0.004 && Math.hypot(tx - x, ty - y) < 0.2;
  if (still) { x = tx; y = ty; power = target; }
  const area = around();
  paint(dirty ? [Math.min(area[0], dirty[0]), Math.min(area[1], dirty[1]), Math.max(area[2], dirty[2]), Math.max(area[3], dirty[3])] : area);
  dirty = power ? area : null;
  frame = still ? 0 : requestAnimationFrame(step);
}
function wake() {
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(step);
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  w = canvas.clientWidth;
  h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.scale(dpr, dpr);
  recolor();
}
function recolor() {
  color = getComputedStyle(canvas).color;
  paint(all());
}

resize();
addEventListener('resize', resize);
// Hell/Dunkel umgeschaltet
matchMedia('(prefers-color-scheme: light)').addEventListener('change', recolor);
new MutationObserver(recolor).observe(document.documentElement, { attributes: true });

// Ohne Maus und bei „Bewegung reduzieren“ bleibt das Raster ruhig
const calm = matchMedia('(prefers-reduced-motion: reduce)');
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || calm.matches) return;
  tx = e.clientX;
  ty = e.clientY;
  if (power < 0.01) { x = tx; y = ty; } // neu im Fenster: dort aufblühen, nicht quer herüberziehen
  target = 1;
  wake();
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { target = 0; wake(); });
