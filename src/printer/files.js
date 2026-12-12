// Dateien auf dem Drucker (SD-Karte) über FTPS im LAN: implizites TLS auf Port 990, Benutzer bblp, Zugangscode.
// Funktioniert auch im Cloud-Modus. Immer nur eine Verbindung gleichzeitig – der Drucker mag nicht mehr.
import { Client } from 'basic-ftp';
import { posix } from 'node:path';
import { hostOnly } from './bambu.js';

export const FOLDERS = ['/', '/cache', '/model', '/timelapse'];
const KINDS = { '.3mf': 'model', '.gcode': 'model', '.mp4': 'timelapse', '.avi': 'timelapse' };

/** nur Dateien direkt in einem der bekannten Ordner, keine Pfadtricks */
export function safePath(path) {
  if (typeof path !== 'string' || path.length > 300 || /[\0\r\n\\]/.test(path)) return null;
  const dir = posix.dirname(path);
  const name = posix.basename(path);
  if (!FOLDERS.includes(dir) || !name || name.startsWith('.') || name.includes('..')) return null;
  if (!KINDS[posix.extname(name).toLowerCase()]) return null;
  return posix.join(dir, name);
}

export function bambuFiles({ host, code, ClientImpl = Client }) {
  const ip = hostOnly(host);
  let queue = Promise.resolve();

  function run(task) {
    const job = queue.then(async () => {
      const c = new ClientImpl(15000);
      try {
        await c.access({ host: ip, port: 990, user: 'bblp', password: code, secure: 'implicit', secureOptions: { rejectUnauthorized: false } });
      } catch (e) {
        c.close();
        throw new Error(e?.code === 530 ? 'Access code rejected – check it on the printer.' : 'Printer storage not reachable – check the IP address and that a card is inserted.');
      }
      try { return await task(c); } finally { c.close(); }
    });
    queue = job.catch(() => {});
    return job;
  }

  return {
    list: () => run(async (c) => {
      const out = [];
      for (const dir of FOLDERS) {
        let entries;
        try { entries = await c.list(dir); } catch { continue; }
        for (const e of entries) {
          const path = safePath(posix.join(dir, e.name));
          if (!e.isFile || !path) continue;
          out.push({ path, name: e.name, folder: dir, kind: KINDS[posix.extname(e.name).toLowerCase()], size: e.size, modifiedAt: e.modifiedAt?.getTime?.() ?? null });
        }
      }
      return out.sort((a, b) => (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0));
    }),
    /** in einen Stream schreiben (HTTP-Antwort) */
    download: (path, stream) => run((c) => c.downloadTo(stream, path)),
    remove: (path) => run((c) => c.remove(path)),
  };
}
