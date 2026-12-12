// Klipper über Moonraker: GET /printer/objects/query
import { num, temp } from './status.js';

const OBJECTS = 'print_stats&virtual_sdcard&extruder&heater_bed&display_status';

export function mapMoonraker(json) {
  const s = json?.result?.status ?? {};
  const ps = s.print_stats ?? {};
  const state = ps.state === 'printing' ? 'printing' : ps.state === 'paused' ? 'paused' : 'idle';
  const active = state !== 'idle';
  const progress = num(s.display_status?.progress) ?? num(s.virtual_sdcard?.progress);
  const elapsed = num(ps.print_duration);
  return {
    state,
    file: active && typeof ps.filename === 'string' && ps.filename ? ps.filename : null,
    progress: active ? progress : null,
    layer: active ? { current: num(ps.info?.current_layer), total: num(ps.info?.total_layer) } : { current: null, total: null },
    remainingS: active && progress && progress > 0.001 && elapsed != null ? Math.max(0, Math.round(elapsed / progress - elapsed)) : null,
    elapsedS: active ? elapsed : null,
    temps: { nozzle: temp(s.extruder?.temperature, s.extruder?.target), bed: temp(s.heater_bed?.temperature, s.heater_bed?.target) },
    result: ps.state === 'complete' ? 'finished' : ps.state === 'cancelled' ? 'cancelled' : ps.state === 'error' ? 'failed' : null,
  };
}

export function moonraker({ host, apiKey = '', fetchFn = fetch }) {
  if (!host) throw new Error('Moonraker needs PRINTER_HOST, e.g. 192.168.1.60:7125.');
  const base = (/^https?:\/\//.test(host) ? host : `http://${host}`).replace(/\/$/, '');
  return {
    async read() {
      let r;
      try {
        r = await fetchFn(`${base}/printer/objects/query?${OBJECTS}`, { signal: AbortSignal.timeout(3000), headers: apiKey ? { 'X-Api-Key': apiKey } : {} });
      } catch (e) {
        throw new Error(e?.name === 'TimeoutError' ? 'No answer within 3 s – is PRINTER_HOST correct?' : 'Moonraker not reachable – is PRINTER_HOST correct (with port, usually 7125)?');
      }
      if (r.status === 401 || r.status === 403) throw new Error('Moonraker rejected the request – check PRINTER_API_KEY.');
      if (!r.ok) throw new Error(`Moonraker answered with ${r.status}.`);
      return mapMoonraker(await r.json());
    },
    close() {},
  };
}
