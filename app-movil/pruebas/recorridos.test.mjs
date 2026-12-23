// Pruebas de la lógica de recorridos: node pruebas/recorridos.test.mjs
import { armar, resumir, valido } from '../src/recorridos.js';
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'PASA  ' : 'FALLA ') + m); if (!c) fallas++; };
let uuid = 0, odo = 0;
// genera ubicaciones como las del SDK: avanzando hacia el norte a cierta velocidad
function tramo(t0, lat0, kmh, minutos, cada = 5, { acc = 8, moving = true } = {}) {
  const out = []; let lat = lat0, t = t0;
  const pasos = Math.round(minutos * 60 / cada), dlat = (kmh / 3.6 * cada) / 111320;
  for (let i = 0; i < pasos; i++) {
    lat += dlat; t += cada * 1000; odo += kmh / 3.6 * cada;
    out.push({ uuid: 'u' + (++uuid), timestamp: new Date(t).toISOString(), is_moving: moving, odometer: odo, coords: { latitude: lat, longitude: -72.9, accuracy: acc, speed: kmh / 3.6 } });
  }
  return { pts: out, t, lat };
}
const parada = (t, lat) => ({ uuid: 'u' + (++uuid), timestamp: new Date(t + 240000).toISOString(), is_moving: false, event: 'motionchange', odometer: odo, coords: { latitude: lat, longitude: -72.9, accuracy: 10, speed: 0 } });

// 1) moto: 12 min a 40 km/h (= 8 km) y se detiene
const t0 = Date.parse('2026-12-23T08:00:00-05:00');
const a = tramo(t0, 11.54, 40, 12);
const viaje1 = [...a.pts, parada(a.t, a.lat)];
// 2) caminata: 15 min a 5 km/h
const b = tramo(a.t + 600000, a.lat, 5, 15);
const viaje2 = [...b.pts, parada(b.t, b.lat)];
// 3) recorrido en curso (sin parada todavía)
const c = tramo(b.t + 900000, b.lat, 30, 3);
// ruido: una ubicación quieta suelta antes de todo
const ruido = { uuid: 'ruido', timestamp: new Date(t0 - 60000).toISOString(), is_moving: false, odometer: 0, coords: { latitude: 11.54, longitude: -72.9, accuracy: 15 } };

const { viajes, enCurso, sueltos } = armar([...c.pts, ruido, ...viaje2, ...viaje1].sort(() => Math.random() - .5));
ok(viajes.length === 2, `arma 2 recorridos terminados (salió ${viajes.length})`);
ok(enCurso && enCurso.length === c.pts.length, 'deja el recorrido en curso aparte');
ok(sueltos.includes('ruido'), 'separa las ubicaciones quietas sueltas');
const r1 = resumir(viajes[0]), r2 = resumir(viajes[1]);
ok(Math.abs(r1.km - 8) < 0.1, `moto: ${r1.km} km (esperado 8)`);
ok(r1.vmax >= 39 && r1.vmax <= 41, `moto: velocidad máxima ${r1.vmax} km/h`);
ok(r1.min >= 11 && r1.min <= 12, `moto: duración ${r1.min} min (sin contar la espera de la parada)`);
ok(r1.vprom >= 38 && r1.vprom <= 44, `moto: promedio ${r1.vprom} km/h`);
ok(valido(r1), 'moto: cuenta como recorrido');
ok(r1.ruta.length > 100 && r1.ruta.length < 400, `moto: ruta con ${r1.ruta.length} puntos (cada 25 m)`);
ok(!valido(r2), `caminata (${r2.km} km a ${r2.vmax} km/h): NO cuenta`);
ok(r1.id === 'r' + Date.parse(viajes[0][0].timestamp), 'id estable por hora de inicio (evita sumar dos veces)');
// manual: aunque vaya despacio, si el usuario lo inició a mano, cuenta
const rm = resumir(viajes[1], Date.parse(viajes[1][0].timestamp) - 1000);
ok(valido(rm) && rm.manual, 'recorrido iniciado a mano cuenta aunque sea lento');
// muy corto
const d = tramo(t0 + 7200000, 11.6, 35, 0.3); const rc = resumir([...d.pts, parada(d.t, d.lat)]);
ok(!valido(rc), `muy corto (${rc.km} km): NO cuenta`);
// odómetro del SDK sin avanzar (precisión mala): usa la suma de tramos de buena precisión
const e = tramo(t0 + 9000000, 11.7, 36, 5); e.pts.forEach(p => p.odometer = 0); const re = resumir([...e.pts, { ...parada(e.t, e.lat), odometer: 0 }]);
ok(Math.abs(re.km - 3) < 0.1, `respaldo sin odómetro: ${re.km} km (esperado 3)`);
console.log(fallas ? `\n${fallas} fallas` : '\nTodas pasan');
process.exit(fallas ? 1 : 0);
