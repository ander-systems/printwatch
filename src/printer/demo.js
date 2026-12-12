// Demo-Drucker: druckt endlos kleine Objekte, damit man Printwatch ohne echten Drucker ausprobieren kann.
// Ein Druck dauert in der Demo ~6 Minuten (180 Schichten), dazwischen 30 s Pause.
import { temp } from './status.js';

const FILES = ['vase_spiral_v3.3mf', 'cable_clip_x8.3mf', 'shoe_holder.3mf', 'desk_organizer.3mf', 'headphone_stand.3mf'];
const LAYERS = 180;
const LAYER_MS = 2000;
const PAUSE_MS = 30000;

export function demo({ now = () => Date.now() } = {}) {
  const t0 = now();
  const cycle = LAYERS * LAYER_MS + PAUSE_MS;
  return {
    async read() {
      const t = now() - t0;
      const n = Math.floor(t / cycle);
      const inCycle = t % cycle;
      const printing = inCycle < LAYERS * LAYER_MS;
      const wobble = Math.sin(t / 7000) * 0.6;
      if (!printing) {
        const cool = Math.max(0, 1 - (inCycle - LAYERS * LAYER_MS) / PAUSE_MS);
        return {
          state: 'idle', file: null, progress: null, layer: { current: null, total: null }, remainingS: null, elapsedS: null,
          temps: { nozzle: temp(28 + 190 * cool, 0), bed: temp(26 + 34 * cool, 0) }, result: 'finished',
        };
      }
      const layer = Math.floor(inCycle / LAYER_MS) + 1;
      return {
        state: 'printing',
        file: FILES[n % FILES.length],
        progress: inCycle / (LAYERS * LAYER_MS),
        layer: { current: layer, total: LAYERS },
        remainingS: Math.round((LAYERS * LAYER_MS - inCycle) / 1000),
        elapsedS: Math.round(inCycle / 1000),
        temps: { nozzle: temp(220 + wobble, 220), bed: temp(60 + wobble / 3, 60) },
        result: null,
      };
    },
    close() {},
  };
}
