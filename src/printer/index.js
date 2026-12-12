import { bambu } from './bambu.js';
import { moonraker } from './moonraker.js';
import { demo } from './demo.js';
import { mqttHost } from './cloud.js';

/** Treiber aus der Konfiguration. Fehler darin → Treiber, der den Grund meldet. */
export function fromConfig(cfg, deps = {}) {
  try {
    if (cfg.type === 'bambu') {
      const cloud = cfg.cloud ? { ...cfg.cloud, mqttHost: mqttHost(cfg.cloud.region) } : null;
      return bambu({ host: cfg.host, serial: cfg.serial, code: cfg.code, cloud, ...deps });
    }
    if (cfg.type === 'moonraker' || cfg.type === 'klipper') return moonraker({ host: cfg.host, apiKey: cfg.apiKey });
    if (cfg.type === 'demo') return demo();
    throw new Error(`Unknown PRINTER_TYPE "${cfg.type}" – use bambu, moonraker or demo.`);
  } catch (e) {
    const reason = e.message;
    return { async read() { throw new Error(reason); }, close() {} };
  }
}

/** nur aus Umgebungsvariablen (Tests, einfache LAN-Installation) */
export const fromEnv = (env = process.env) => fromConfig({
  type: (env.PRINTER_TYPE || 'bambu').toLowerCase(), host: env.PRINTER_HOST, serial: env.PRINTER_SERIAL, code: env.PRINTER_CODE, apiKey: env.PRINTER_API_KEY, cloud: null,
});

export const defaultName = (cfg) =>
  cfg.name || ({ bambu: cfg.model ? `Bambu Lab ${cfg.model}` : 'Bambu Lab', moonraker: 'Klipper', klipper: 'Klipper', demo: 'Demo printer' })[cfg.type] || '3D printer';
