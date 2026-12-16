// Einstellungen: Umgebungsvariablen als Grundlage, die Einrichtungsseite überschreibt sie.
// Gespeichert in /data/settings.json (nur für den Container-Benutzer lesbar). Kein Passwort – nur das Cloud-Token.
import { readFile, writeFile, rename, chmod } from 'node:fs/promises';
import { join } from 'node:path';

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export const TYPES = ['bambu', 'moonraker', 'demo'];
/** Akzentfarben fürs Aussehen – die Werte stehen in app.css */
export const ACCENTS = ['blue', 'mint', 'amber', 'coral', 'violet', 'rose'];
export const THEMES = ['dark', 'light', 'auto'];
export const LANGS = ['auto', 'en', 'de'];
/** Bereiche des Dashboards, die man ausblenden kann */
export const SECTIONS = ['camera', 'temps', 'stats', 'history', 'dots'];
/** Bambu-Modelle zur Auswahl (die Kamera hängt am Modell) */
export const MODELS = ['A1 mini', 'A1', 'P1P', 'P1S', 'X1C', 'X1E', 'H2D'];

/** Aussehen prüfen – Unbekanntes fällt auf den Standard zurück */
export function normalizeLook(l = {}, env = {}) {
  return {
    title: clean(l.title).slice(0, 40),
    accent: ACCENTS.includes(l.accent) ? l.accent : 'blue',
    theme: THEMES.includes(l.theme) ? l.theme : 'dark',
    lang: LANGS.includes(l.lang) ? l.lang : (['en', 'de'].includes(env.UI_LANG) ? env.UI_LANG : 'auto'),
    hide: Array.isArray(l.hide) ? SECTIONS.filter((s) => l.hide.includes(s)) : [],
  };
}

export class Config {
  constructor(dir, env = process.env) {
    this.file = join(dir, 'settings.json');
    this.env = env;
    this.stored = { printer: {}, cloud: null, look: {} };
  }

  async load() {
    try {
      const s = JSON.parse(await readFile(this.file, 'utf8'));
      this.stored = { printer: s.printer ?? {}, cloud: s.cloud ?? null, look: s.look ?? {} };
    } catch { /* noch nichts eingerichtet */ }
    return this;
  }

  async save(patch) {
    this.stored = {
      printer: { ...this.stored.printer, ...(patch.printer ?? {}) },
      cloud: 'cloud' in patch ? patch.cloud : this.stored.cloud,
      look: patch.look ? normalizeLook(patch.look) : this.stored.look,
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
      type: clean(p.type) || clean(e.PRINTER_TYPE).toLowerCase() || 'bambu',
      name: clean(p.name) || clean(e.PRINTER_NAME),
      model: clean(p.model) || clean(e.PRINTER_MODEL),
      host: clean(p.host) || clean(e.PRINTER_HOST),
      serial: clean(p.serial) || clean(e.PRINTER_SERIAL),
      code: clean(p.code) || clean(e.PRINTER_CODE),
      apiKey: clean(p.apiKey) || clean(e.PRINTER_API_KEY),
      cloud: c?.token && c?.username ? { token: c.token, username: c.username, region: c.region, email: c.email } : null,
    };
  }

  look() {
    return normalizeLook(this.stored.look, this.env);
  }

  /** für die Einrichtungsseite – ohne Token, Zugangscode und API-Schlüssel */
  view() {
    const v = this.effective();
    return {
      type: v.type, name: v.name, model: v.model, host: v.host, serial: v.serial, hasCode: Boolean(v.code), hasApiKey: Boolean(v.apiKey),
      cloud: v.cloud ? { email: v.cloud.email, region: v.cloud.region } : null,
      look: this.look(),
    };
  }
}
