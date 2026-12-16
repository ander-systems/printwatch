// Druckverlauf: erkennt Start und Ende eines Drucks aus den Zustandswechseln und speichert ihn in /data.
// history.json = fertige Drucke (neueste zuerst), current.json = laufender Druck (übersteht Neustarts).
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_JOBS = 5000;
const SAVE_EVERY_MS = 60_000;

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJson(file, value) {
  await writeFile(file + '.tmp', JSON.stringify(value));
  await rename(file + '.tmp', file); // atomar: nie eine halb geschriebene Datei
}

export class Tracker {
  /** @param {string} dir @param {() => number} now */
  constructor(dir, now = () => Date.now()) {
    this.dir = dir;
    this.now = now;
    this.jobs = [];
    this.current = null;
    this.savedAt = 0;
    this.writable = true;
  }

  async load() {
    await mkdir(this.dir, { recursive: true }).catch(() => (this.writable = false));
    this.jobs = await readJson(join(this.dir, 'history.json'), []);
    this.current = await readJson(join(this.dir, 'current.json'), null);
    return this;
  }

  async save(what = 'current') {
    if (!this.writable) return;
    try {
      if (what === 'history') await writeJson(join(this.dir, 'history.json'), this.jobs);
      await writeJson(join(this.dir, 'current.json'), this.current);
      this.savedAt = this.now();
    } catch {
      this.writable = false; // z. B. ohne Volume – Printwatch läuft trotzdem weiter
    }
  }

  /** mit jedem neuen Stand aufrufen; gibt true zurück, wenn ein Druck fertig wurde */
  async observe(s) {
    const t = this.now();
    if (s.state === 'offline') return false; // Drucker nicht erreichbar ≠ Druck vorbei
    const active = s.state === 'printing' || s.state === 'paused';
    if (active) {
      if (this.current && s.file && this.current.file && s.file !== this.current.file) await this.finish(t, null);
      if (!this.current) {
        this.current = { file: s.file, startedAt: t - (s.elapsedS ?? 0) * 1000, layers: 0, progress: 0 };
        await this.save();
      }
      this.current.layers = Math.max(this.current.layers, s.layer.current ?? 0);
      this.current.progress = Math.max(this.current.progress, s.progress ?? 0);
      this.current.file ??= s.file;
      if (t - this.savedAt > SAVE_EVERY_MS) await this.save();
      return false;
    }
    if (this.current) { await this.finish(t, s.result); return true; }
    return false;
  }

  async finish(t, result) {
    const c = this.current;
    this.jobs.unshift({
      file: c.file,
      startedAt: c.startedAt,
      finishedAt: t,
      durationS: Math.max(0, Math.round((t - c.startedAt) / 1000)),
      layers: c.layers,
      result: result ?? (c.progress >= 0.98 ? 'finished' : 'cancelled'),
    });
    this.jobs.length = Math.min(this.jobs.length, MAX_JOBS);
    this.current = null;
    await this.save('history');
  }

  stats() {
    const done = this.jobs.filter((j) => j.result === 'finished');
    return {
      prints: done.length,
      hours: Math.round((done.reduce((a, j) => a + j.durationS, 0) / 3600) * 10) / 10,
      successRate: this.jobs.length ? Math.round((done.length / this.jobs.length) * 100) : null,
      last: this.jobs[0] ?? null,
    };
  }
}
