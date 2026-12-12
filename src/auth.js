// Schutz für Einrichtung und Dateien: ADMIN_PASSWORD aus der .env, Sitzung per HttpOnly-Cookie.
// Ohne ADMIN_PASSWORD ist die Einrichtung gesperrt (das Dashboard bleibt offen).
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = 'pw_session';
const TTL_MS = 12 * 60 * 60 * 1000;
const hash = (s) => createHash('sha256').update(String(s)).digest();

export function auth({ password = process.env.ADMIN_PASSWORD, now = () => Date.now() } = {}) {
  const expected = password ? hash(password) : null;
  const sessions = new Map(); // token → { expires, pending }
  const attempts = new Map(); // ip → [zeitpunkte]

  const tokenOf = (req) => {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const [k, v] = part.trim().split('=');
      if (k === COOKIE && v) return v;
    }
    return null;
  };

  return {
    enabled: Boolean(expected),

    /** → Sitzung oder null */
    session(req) {
      const t = tokenOf(req);
      const s = t && sessions.get(t);
      if (!s) return null;
      if (s.expires < now()) { sessions.delete(t); return null; }
      return s;
    },

    /** → { cookie } | { error, status } */
    login(pw, ip = '') {
      if (!expected) return { status: 403, error: 'Setup is locked – set ADMIN_PASSWORD in the .env and restart.' };
      const t = now();
      const recent = (attempts.get(ip) ?? []).filter((x) => t - x < 10 * 60 * 1000);
      if (recent.length >= 5) return { status: 429, error: 'Too many attempts – wait a few minutes.' };
      if (!timingSafeEqual(hash(pw ?? ''), expected)) {
        attempts.set(ip, [...recent, t]);
        return { status: 401, error: 'Wrong password.' };
      }
      attempts.delete(ip);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, { expires: t + TTL_MS, pending: null });
      return { cookie: `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL_MS / 1000}` };
    },

    logout(req) {
      const t = tokenOf(req);
      if (t) sessions.delete(t);
      return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
    },
  };
}

/** Änderungen nur von der eigenen Seite (Schutz gegen fremde Webseiten, die Formulare abschicken) */
export function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
