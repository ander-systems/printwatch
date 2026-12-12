// Einheitlicher Druckerstand – egal ob Bambu, Moonraker oder Demo.
/**
 * @typedef {'printing'|'paused'|'idle'|'offline'} State
 * @typedef {{ current: number|null, target: number|null }} Temp
 * @typedef {{
 *   state: State,
 *   file: string|null,
 *   progress: number|null,          // 0…1
 *   layer: { current: number|null, total: number|null },
 *   remainingS: number|null,
 *   elapsedS: number|null,
 *   temps: { nozzle: Temp, bed: Temp },
 *   result: 'finished'|'failed'|'cancelled'|null,   // Ergebnis des letzten Drucks, falls bekannt
 *   reason?: string|null,           // nur bei offline: verständlicher Grund
 * }} Status
 */

export const num = (v) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null);
export const temp = (current, target) => ({ current: num(current) != null ? Math.round(num(current) * 10) / 10 : null, target: num(target) });

/** @returns {Status} */
export const offline = (reason = null) => ({
  state: 'offline', file: null, progress: null, layer: { current: null, total: null }, remainingS: null, elapsedS: null,
  temps: { nozzle: temp(null, null), bed: temp(null, null) }, result: null, reason,
});
