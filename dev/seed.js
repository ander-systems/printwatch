// Nur für die Entwicklung: Beispiel-Verlauf über 14 Monate, damit die Statistik etwas zeigt.
// Schreibt nur, wenn es noch keinen Verlauf gibt. Nicht im Image (Dockerfile kopiert nur src/ und public/).
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = process.env.DATA_DIR || '/data';
const file = join(dir, 'history.json');
if (await access(file).then(() => true, () => false)) process.exit(0);

const FILES = [['vase_spiral_v3', 5.5], ['cable_clip_x8', 0.8], ['shoe_holder', 7.5], ['desk_organizer', 9], ['headphone_stand', 6], ['drawer_label', 0.4], ['plant_pot_120', 11]];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const jobs = [];
let t = Date.now() - 425 * 86400_000;
while (true) {
  const [name, hours] = FILES[Math.floor(rnd() ** 1.4 * FILES.length)];
  const x = rnd();
  const result = x < 0.07 ? 'failed' : x < 0.12 ? 'cancelled' : 'finished';
  const full = hours * 3600 * (0.9 + rnd() * 0.2);
  const durationS = Math.round(result === 'finished' ? full : full * (0.05 + rnd() * 0.6));
  const end = t + durationS * 1000;
  if (end > Date.now() - 3600_000) break;
  jobs.unshift({ file: `${name}.3mf`, startedAt: Math.round(t), finishedAt: Math.round(end), durationS, layers: Math.round(durationS / 70), result });
  t = end + (0.3 + rnd() ** 2 * 70) * 3600_000;
}
await mkdir(dir, { recursive: true });
await writeFile(file, JSON.stringify(jobs));
console.log(`Beispiel-Verlauf: ${jobs.length} Drucke`);
