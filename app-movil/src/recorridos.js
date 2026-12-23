// Lógica pura de recorridos (sin Capacitor), para poder probarla aparte: pruebas/recorridos.test.mjs
export const MIN_KM = 0.3, VEL_MOTOR = 20;
export function tiempo(l) { const t = typeof l.timestamp === 'number' ? l.timestamp : Date.parse(l.timestamp); return isNaN(t) ? 0 : t; }
export function distM(a, b) {
  const R = 6371e3, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export function armar(locs) {
  const ordenadas = locs.slice().sort((a, b) => tiempo(a) - tiempo(b));
  const viajes = [], sueltos = [];
  let cur = null;
  for (const l of ordenadas) {
    if (!cur) { if (l.is_moving) cur = [l]; else sueltos.push(l.uuid); continue; }
    cur.push(l);
    if (!l.is_moving) { viajes.push(cur); cur = null; }   // la ubicación de "se detuvo" cierra el recorrido
  }
  return { viajes, enCurso: cur, sueltos };
}
export function resumir(pts, manualDesde) {
  const ini = pts[0], fin = pts[pts.length - 1];
  const moviendo = pts.filter(p => p.is_moving), ultMov = moviendo[moviendo.length - 1] || fin;
  let km = Math.max(0, ((fin.odometer || 0) - (ini.odometer || 0)) / 1000);
  // respaldo por si el odómetro del SDK no avanzó (por ejemplo, ubicaciones de mala precisión): suma de tramos
  if (km < 0.05) { let m = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1].coords, b = pts[i].coords; if (a && b && b.accuracy <= 30) m += distM([a.latitude, a.longitude], [b.latitude, b.longitude]); } km = m / 1000; }
  let vmax = 0;
  for (const p of pts) { const c = p.coords || {}; if (c.speed > 0 && c.speed < 70 && (c.accuracy || 99) <= 30) vmax = Math.max(vmax, c.speed * 3.6); }
  const t0 = tiempo(ini), t1 = tiempo(ultMov), min = Math.max(1, Math.round((t1 - t0) / 60000));
  const ruta = []; let ult = null;
  for (const p of pts) { const c = p.coords; if (!c || c.accuracy > 40) continue; const q = [Math.round(c.latitude * 1e5) / 1e5, Math.round(c.longitude * 1e5) / 1e5]; if (!ult || distM(ult, q) >= 25) { ruta.push(q); ult = q; } }
  const manual = !!(manualDesde && t0 >= manualDesde - 120000);
  return {
    id: 'r' + t0, ini: new Date(t0).toISOString(), fin: new Date(t1).toISOString(),
    km: Math.round(km * 100) / 100, vmax: Math.round(vmax), vprom: Math.round(km / (min / 60)), min, manual, ruta,
  };
}

/** ¿Cuenta como recorrido en vehículo? (no a pie, ni en bicicleta, ni muy corto) */
export function valido(r) { return r.km >= MIN_KM && (r.manual || r.vmax >= VEL_MOTOR); }
