// Einstellungen: Umgebungsvariablen als Grundlage, die Einrichtungsseite überschreibt sie.
// Gespeichert in /data/settings.json (nur für den Container-Benutzer lesbar). Kein Passwort – nur das Cloud-Token.
import { readFile, writeFile, rename, chmod } from 'node:fs/promises';
import { join } from 'node:path';

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export class Config {
  constructor(dir, env = process.env) {
    this.file = join(dir, 'settings.json');
    this.env = env;
    this.stored = { printer: {}, cloud: null };
  }

  async load() {
    try {
      const s = JSON.parse(await readFile(this.file, 'utf8'));
      this.stored = { printer: s.printer ?? {}, cloud: s.cloud ?? null };
    } catch { /* noch nichts eingerichtet */ }
    return this;
  }

  async save(patch) {
    this.stored = {
      printer: { ...this.stored.printer, ...(patch.printer ?? {}) },
      cloud: 'cloud' in patch ? patch.cloud : this.stored.cloud,
    };
    await writeFile(this.file + '.tmp', JSON.stringify(this.stored, null, 2), { mode: 0o600 });
    await rename(this.file + '.tmp', this.file);
    await chmod(this.file, 0o600).catch(() => {});
  }

  /** die Werte, mit denen Printwatch arbeitet */
  effective() {
    const e = this.env;
    const p = this.stored.printer;
    const c = this.stored.cloud;
    return {
      type: clean(e.PRINTER_TYPE).toLowerCase() || 'bambu',
      name: clean(p.name) || clean(e.PRINTER_NAME),
      model: clean(p.model) || clean(e.PRINTER_MODEL),
      host: clean(p.host) || clean(e.PRINTER_HOST),
      serial: clean(p.serial) || clean(e.PRINTER_SERIAL),
      code: clean(p.code) || clean(e.PRINTER_CODE),
      apiKey: clean(e.PRINTER_API_KEY),
      cloud: c?.token && c?.username ? { token: c.token, username: c.username, region: c.region, email: c.email } : null,
    };
  }

  /** für die Einrichtungsseite – ohne Token und ohne Zugangscode */
  view() {
    const v = this.effective();
    return {
      type: v.type, name: v.name, model: v.model, host: v.host, serial: v.serial, hasCode: Boolean(v.code),
      cloud: v.cloud ? { email: v.cloud.email, region: v.cloud.region } : null,
    };
  }
}
