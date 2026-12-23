/* VehiX nativo (Capacitor): kilometraje automático con Transistorsoft Background Geolocation.
 *
 * La app web ya habla con "window.VehiXNative" (la usaba la app de Android anterior). Este archivo crea ese mismo
 * objeto, pero por debajo usa Capacitor, así la app web funciona igual en Android y en iPhone sin cambios grandes.
 *
 * Cómo se registra un recorrido:
 *  - El SDK detecta con los sensores de movimiento cuándo el teléfono empieza a moverse y cuándo se queda quieto.
 *    Mientras se mueve guarda ubicaciones (con su odómetro en metros) en su propia base de datos, aunque la app
 *    esté cerrada (stopOnTerminate: false, startOnBoot: true).
 *  - Un recorrido es la serie de ubicaciones entre "empezó a moverse" y "se detuvo".
 *  - Cuando la app está abierta (o iOS la despierta en segundo plano), aquí se arman los recorridos terminados y se
 *    entregan a la app web, que los suma al odómetro del vehículo (traerRecorridos en index.html).
 *  - A pie o en bicicleta no cuenta: un vehículo con motor pasa de 20 km/h en algún momento.
 *
 * Los métodos de VehiXNative son síncronos (así los usaba la app web): devuelven lo último que se sabe y se
 * actualizan por detrás; cuando algo cambia se avisa con eventos ('vehixperm', 'vehixvolver', 'vehixrecorrido').
 */
import { Capacitor } from '@capacitor/core';
import BackgroundGeolocation, { DesiredAccuracy, LocationFilterPolicy, LogLevel } from '@transistorsoft/capacitor-background-geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';

const ES_IOS = Capacitor.getPlatform() === 'ios';
const MIN_KM = 0.3;          // recorridos más cortos no se suman
const VEL_MOTOR = 20;        // km/h: velocidad mínima que alcanza un vehículo con motor
const STOP_MIN = 4;          // minutos quieto para dar el recorrido por terminado

// ------------------------------------------------------------------ estado en memoria
const C = {
  listo: false, activo: false, moviendo: false, odoInicio: null, inicioVivo: 0, kmVivo: 0,
  perm: { ubicacion: false, siempre: false, actividad: true, notificaciones: false, bateria: true },
  noti: 'default', pend: [], uuidsDe: {},
};
const leer = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
const flags = () => leer('vx-rec', {});
const ponerFlag = (k, v) => { const f = flags(); f[k] = v; guardar('vx-rec', f); };
const emitir = ev => { try { window.dispatchEvent(new Event(ev)); } catch (e) { } };
const hash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) % 2000000000 + 1000; };

// ------------------------------------------------------------------ configuración del motor de ubicación
const CONFIG = {
  logger: { logLevel: LogLevel.Warning },
  geolocation: {
    desiredAccuracy: DesiredAccuracy.High,
    distanceFilter: 15,                 // una ubicación cada 15 m mientras se mueve
    stationaryRadius: 25,
    stopTimeout: STOP_MIN,
    locationAuthorizationRequest: 'Always',
    showsBackgroundLocationIndicator: false,
    filter: { policy: LocationFilterPolicy.Adjust, useKalman: true, trackingAccuracyThreshold: 30, odometerAccuracyThreshold: 25, maxImpliedSpeed: 70 },
  },
  activity: { stopOnStationary: false },
  app: {
    stopOnTerminate: false, startOnBoot: true, enableHeadless: true, heartbeatInterval: 900,
    notification: { title: 'VehiX · Registrando recorrido', text: 'Midiendo los kilómetros con el GPS', smallIcon: 'drawable/ic_noti', color: '#1769FF', channelName: 'Recorridos en curso' },
    backgroundPermissionRationale: {
      title: '¿Permitir que VehiX use tu ubicación todo el tiempo?',
      message: 'Para registrar tus recorridos y sumar los kilómetros aunque la app esté cerrada, elige "{backgroundPermissionOptionLabel}".',
      positiveAction: 'Cambiar a "{backgroundPermissionOptionLabel}"', negativeAction: 'Ahora no',
    },
  },
  persistence: { maxDaysToPersist: 21, maxRecordsToPersist: 20000 },
};

// ------------------------------------------------------------------ permisos y estado
async function refrescarEstado() {
  try {
    const pv = await BackgroundGeolocation.getProviderState();
    // iOS/Android: 3 = siempre, 4 = solo mientras se usa (AuthorizationStatus)
    C.perm.ubicacion = pv.status === 3 || pv.status === 4;
    C.perm.siempre = pv.status === 3;
  } catch (e) { }
  try { const n = await LocalNotifications.checkPermissions(); C.noti = n.display === 'granted' ? 'granted' : n.display === 'denied' ? 'denied' : 'default'; C.perm.notificaciones = C.noti === 'granted'; } catch (e) { }
  if (!ES_IOS) { try { C.perm.bateria = await BackgroundGeolocation.deviceSettings.isIgnoringBatteryOptimizations(); } catch (e) { } }
  try { const st = await BackgroundGeolocation.getState(); C.activo = !!st.enabled; C.moviendo = !!(st.enabled && st.isMoving); } catch (e) { }
}

// Con el permiso de ubicación dado, el kilometraje automático se enciende solo (salvo que el usuario lo apague)
async function encenderSiCorresponde() {
  if (flags().desactivado || !C.perm.ubicacion) return;
  try { const st = await BackgroundGeolocation.getState(); if (!st.enabled) { await BackgroundGeolocation.start(); C.activo = true; } } catch (e) { }
}

// ------------------------------------------------------------------ recorridos a partir de las ubicaciones guardadas
function tiempo(l) { const t = typeof l.timestamp === 'number' ? l.timestamp : Date.parse(l.timestamp); return isNaN(t) ? 0 : t; }
function distM(a, b) {
  const R = 6371e3, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function armar(locs) {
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
function resumir(pts, manualDesde) {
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
async function refrescarViajes() {
  let locs = [];
  try { locs = await BackgroundGeolocation.getLocations(); } catch (e) { return; }
  const { viajes, enCurso } = armar(locs);
  const conf = new Set(leer('vx-conf', []));
  const manualDesde = flags().manualDesde || 0, nuevos = [], descartar = [];
  C.uuidsDe = {};
  for (const pts of viajes) {
    const r = resumir(pts, manualDesde);
    C.uuidsDe[r.id] = pts.map(p => p.uuid);
    if (conf.has(r.id)) { descartar.push(...C.uuidsDe[r.id]); continue; }
    if (r.km < MIN_KM || (!r.manual && r.vmax < VEL_MOTOR)) { descartar.push(...C.uuidsDe[r.id]); continue; }   // a pie, en bicicleta o muy corto
    nuevos.push(r);
  }
  // recorrido en curso: km en vivo y desde cuándo
  if (enCurso && enCurso.length) {
    C.moviendo = true; C.odoInicio = enCurso[0].odometer || 0; C.inicioVivo = tiempo(enCurso[0]);
    const u = enCurso[enCurso.length - 1]; C.kmVivo = Math.max(0, ((u.odometer || 0) - C.odoInicio) / 1000);
  }
  for (const id of descartar) { try { await BackgroundGeolocation.destroyLocation(id); } catch (e) { } }
  const antes = C.pend.map(r => r.id).join();
  C.pend = nuevos;
  if (nuevos.length && nuevos.map(r => r.id).join() !== antes) {
    emitir('vehixrecorrido');
    if (document.hidden) avisarRecorridos(nuevos);
  }
}

// Notificación cuando termina un recorrido y la app no está a la vista (en Android con la app cerrada lo hace la
// clase nativa BackgroundGeolocationHeadlessTask; en iOS, cuando el sistema despierta la app)
async function avisarRecorridos(rs) {
  const avisados = new Set(leer('vx-avisados', []));
  const cfg = leer('vx-rec-config', {});
  for (const r of rs) {
    if (avisados.has(r.id)) continue; avisados.add(r.id);
    const km = String(Math.round(r.km * (cfg.factor || 1) * 10) / 10).replace('.', ',');
    try {
      await LocalNotifications.schedule({ notifications: [{ id: hash(r.id), title: 'Recorrido registrado: ' + km + ' km', body: (cfg.nombre || 'Tu vehículo') + '. Toca para verlo.', extra: { ir: 'recorridos' } }] });
    } catch (e) { }
  }
  guardar('vx-avisados', [...avisados].slice(-200));
}

// ------------------------------------------------------------------ avisos de mantenimiento (programar)
async function programar(lista) {
  let L = []; try { L = JSON.parse(lista) || []; } catch (e) { }
  const vistos = leer('vx-avisos-vistos', {}), ahora = Date.now(), ids = new Set();
  const notis = [];
  for (const a of L) {
    const id = hash('mant|' + a.k); ids.add(id);
    if (vistos[a.k]) continue;                                    // ya se mostró
    const [y, m, d] = String(a.desde || '').split('-').map(Number);
    let cuando = y ? new Date(y, (m || 1) - 1, d || 1, 9, 0, 0).getTime() : ahora;
    if (cuando < ahora + 60000) cuando = ahora + 60000;           // si ya pasó, en un minuto
    notis.push({ id, title: a.t, body: a.s, schedule: { at: new Date(cuando), allowWhileIdle: true }, extra: { k: a.k } });
  }
  try {
    const pend = await LocalNotifications.getPending();
    const sobran = (pend.notifications || []).filter(n => n.extra && n.extra.k && !ids.has(n.id)).map(n => ({ id: n.id }));
    if (sobran.length) await LocalNotifications.cancel({ notifications: sobran });
    if (notis.length) await LocalNotifications.schedule({ notifications: notis });
  } catch (e) { }
}

// ------------------------------------------------------------------ el puente que usa la app web
window.VehiXNative = {
  // notificaciones
  estado: () => C.noti,
  permitir() {
    LocalNotifications.requestPermissions().then(r => { C.noti = r.display === 'granted' ? 'granted' : 'denied'; C.perm.notificaciones = C.noti === 'granted'; emitir('vehixperm'); }).catch(() => { });
    return C.noti === 'granted' ? 'granted' : 'pendiente';
  },
  notify(t, s, k) { LocalNotifications.schedule({ notifications: [{ id: hash('n|' + k), title: t, body: s }] }).catch(() => { }); },
  programar(lista) { programar(lista); },
  async compartirArchivo(b64, nombre, mime) {
    try {
      const f = await Filesystem.writeFile({ path: nombre, data: b64, directory: Directory.Cache });
      await Share.share({ title: nombre, files: [f.uri] });
    } catch (e) { }
  },

  // kilometraje automático
  recEstado: () => JSON.stringify({
    activo: C.activo, grabando: C.moviendo, permisos: C.perm, android: ES_IOS ? 0 : 1, ios: ES_IOS,
    km: Math.round(C.kmVivo * 10) / 10, min: C.moviendo && C.inicioVivo ? Math.round((Date.now() - C.inicioVivo) / 60000) : 0,
    preguntado: !!flags().preguntado, capacitor: true,
  }),
  recPedirPermiso() {
    ponerFlag('preguntado', true); ponerFlag('desactivado', false);
    (async () => {
      try { await BackgroundGeolocation.requestPermission(); } catch (e) { }
      try { await LocalNotifications.requestPermissions(); } catch (e) { }
      await refrescarEstado(); await encenderSiCorresponde(); await refrescarEstado();
      emitir('vehixperm');
      if (!ES_IOS && C.perm.ubicacion && !C.perm.bateria) setTimeout(pedirBateria, 800);
    })();
    return C.perm.siempre ? 'listo' : 'pidiendo';
  },
  abrirAjustes() { BackgroundGeolocation.deviceSettings.showPowerManager().then(r => BackgroundGeolocation.deviceSettings.show(r)).catch(() => abrirAjustesSistema()); },
  abrirBateria() { pedirBateria(); },
  recActivar(si) {
    ponerFlag('desactivado', !si);
    if (si) { if (!C.perm.ubicacion) return false; BackgroundGeolocation.start().then(() => { C.activo = true; emitir('vehixperm'); }).catch(() => { }); }
    else { BackgroundGeolocation.stop().then(() => { C.activo = false; C.moviendo = false; emitir('vehixperm'); }).catch(() => { }); }
    return true;
  },
  recConfig(json) {
    guardar('vx-rec-config', JSON.parse(json || '{}'));
    Preferences.set({ key: 'vehix-rec-config', value: json || '{}' }).catch(() => { });   // la lee la clase nativa de Android
  },
  recPendientes: () => JSON.stringify(C.pend),
  recConfirmar(idsJson) {
    let ids = []; try { ids = JSON.parse(idsJson); } catch (e) { }
    const conf = leer('vx-conf', []); conf.push(...ids); guardar('vx-conf', conf.slice(-500));
    const borrar = ids.flatMap(id => C.uuidsDe[id] || []);
    C.pend = C.pend.filter(r => !ids.includes(r.id));
    (async () => { for (const u of borrar) { try { await BackgroundGeolocation.destroyLocation(u); } catch (e) { } } })();
  },
  recIniciar() {
    if (!C.perm.ubicacion) return false;
    ponerFlag('manualDesde', Date.now());
    (async () => { try { if (!C.activo) await BackgroundGeolocation.start(); await BackgroundGeolocation.changePace(true); C.activo = true; C.moviendo = true; C.inicioVivo = Date.now(); C.kmVivo = 0; C.odoInicio = await BackgroundGeolocation.getOdometer(); } catch (e) { } emitir('vehixvolver'); })();
    return true;
  },
  recTerminar(guardarlo) {
    (async () => { try { await BackgroundGeolocation.changePace(false); } catch (e) { } C.moviendo = false; setTimeout(refrescarViajes, 1500); })();
  },
};

function pedirBateria() {
  BackgroundGeolocation.deviceSettings.showIgnoreBatteryOptimizations().then(r => BackgroundGeolocation.deviceSettings.show(r)).catch(() => { });
}
function abrirAjustesSistema() { try { BackgroundGeolocation.showSettings && BackgroundGeolocation.showSettings(); } catch (e) { } }

// ------------------------------------------------------------------ aviso al instalar (Google y Apple exigen explicar antes de pedir)
function avisoInicial() {
  if (flags().preguntado || document.getElementById('vx-aviso')) return;
  const d = document.createElement('div');
  d.id = 'vx-aviso';
  d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Kilometraje automático');
  d.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(3,5,9,.86);display:grid;place-items:center;padding:20px;font-family:system-ui,-apple-system,sans-serif';
  d.innerHTML = `<div style="max-width:420px;width:100%;background:#0f1522;color:#e8edf5;border:1px solid #263043;border-radius:20px;padding:22px;display:grid;gap:12px">
    <div style="font-size:34px">📍</div>
    <h2 style="margin:0;font-size:21px">Kilometraje automático</h2>
    <p style="margin:0;color:#aab4c4;font-size:15px">VehiX registra cada recorrido y suma los kilómetros solo, para avisarte a tiempo del cambio de aceite y las piezas. No tienes que acordarte de nada.</p>
    <p style="margin:0;font-size:15px"><b>VehiX recopila datos de ubicación para detectar tus recorridos, medir los kilómetros y actualizar el odómetro automáticamente, incluso cuando la app está cerrada o no se está usando.</b></p>
    <ul style="margin:0;padding-left:18px;color:#aab4c4;font-size:14px;display:grid;gap:4px">
      <li>Las rutas se guardan solo en este teléfono.</li>
      <li>No compartimos tu ubicación con nadie ni la usamos para publicidad.</li>
      <li>Puedes desactivarlo cuando quieras en Recorridos.</li></ul>
    ${ES_IOS ? '<p style="margin:0;color:#aab4c4;font-size:14px">Cuando el iPhone pregunte, elige <b>"Permitir al usar la app"</b> y luego, cuando lo vuelva a preguntar, <b>"Cambiar a Permitir siempre"</b>.</p>' : '<p style="margin:0;color:#aab4c4;font-size:14px">Android te pedirá la ubicación y luego que elijas <b>"Permitir todo el tiempo"</b>.</p>'}
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
      <button id="vx-si" style="flex:1;min-height:48px;border:0;border-radius:14px;background:#1769ff;color:#fff;font-size:16px;font-weight:700">Activar</button>
      <button id="vx-no" style="min-height:48px;padding:0 18px;border:1px solid #33405a;border-radius:14px;background:transparent;color:#e8edf5;font-size:15px">Ahora no</button></div></div>`;
  document.body.appendChild(d);
  d.querySelector('#vx-si').onclick = () => { d.remove(); window.VehiXNative.recPedirPermiso(); };
  d.querySelector('#vx-no').onclick = () => { d.remove(); ponerFlag('preguntado', true); emitir('vehixperm'); };
}

// ------------------------------------------------------------------ arranque
async function iniciar() {
  BackgroundGeolocation.onMotionChange(ev => {
    C.moviendo = !!ev.isMoving;
    if (ev.isMoving) { C.inicioVivo = Date.now(); C.kmVivo = 0; C.odoInicio = ev.location ? ev.location.odometer : null; }
    else setTimeout(refrescarViajes, 1500);
    emitir('vehixvolver');
  });
  BackgroundGeolocation.onLocation(l => {
    if (C.moviendo && C.odoInicio != null) C.kmVivo = Math.max(0, ((l.odometer || 0) - C.odoInicio) / 1000);
  }, () => { });
  BackgroundGeolocation.onProviderChange(() => { refrescarEstado().then(encenderSiCorresponde).then(() => emitir('vehixperm')); });
  BackgroundGeolocation.onEnabledChange(on => { C.activo = !!on; emitir('vehixperm'); });

  try { const st = await BackgroundGeolocation.ready(CONFIG); C.activo = !!st.enabled; C.moviendo = !!(st.enabled && st.isMoving); } catch (e) { }
  await refrescarEstado();
  await encenderSiCorresponde();
  await refrescarViajes();
  C.listo = true;
  emitir('vehixperm');
  const mostrar = () => { if (document.body) avisoInicial(); else setTimeout(mostrar, 300); };
  setTimeout(mostrar, 1200);
}

// botón atrás de Android: vuelve a la pantalla anterior o deja la app en segundo plano
App.addListener('backButton', () => {
  const abierto = document.querySelector('.ov,[role=dialog]');
  if (abierto) { const c = abierto.querySelector('[data-act=cerrar]'); if (c) { c.click(); return; } }
  if (location.hash && !['#inicio', '#', ''].includes(location.hash)) history.back(); else App.minimizeApp();
});
// al volver a la app: estado, permisos y recorridos nuevos
App.addListener('resume', async () => { await refrescarEstado(); await encenderSiCorresponde(); await refrescarViajes(); emitir('vehixvolver'); });
LocalNotifications.addListener('localNotificationActionPerformed', a => { const ir = a.notification && a.notification.extra && a.notification.extra.ir; if (ir) location.hash = ir; });
// km en vivo mientras se graba (la app web refresca cada 5 s)
setInterval(() => { if (C.moviendo) BackgroundGeolocation.getOdometer().then(o => { if (C.odoInicio != null) C.kmVivo = Math.max(0, (o - C.odoInicio) / 1000); }).catch(() => { }); }, 5000);

iniciar();
