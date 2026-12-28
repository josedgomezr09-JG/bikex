// Motor de ubicación falso para probar el puente en un navegador
const L = window.__bg = { st: { enabled: false, isMoving: false }, status: 0, locs: [], odo: 0, oyentes: {}, pedidos: 0 };
const on = n => cb => { (L.oyentes[n] = L.oyentes[n] || []).push(cb); return { remove() { } }; };
export const DesiredAccuracy = { High: -1 }, LocationFilterPolicy = { Adjust: 1 }, LogLevel = { Warning: 2 }, NotificationPriority = { Min: -2 };
export default {
  ready: async () => ({ ...L.st }), getState: async () => ({ ...L.st }), start: async () => { L.st.enabled = true; return { ...L.st }; }, stop: async () => { L.st.enabled = false; },
  getProviderState: async () => ({ status: L.status, enabled: true }), requestPermission: async () => { L.pedidos++; L.status = 3; return 3; },
  getLocations: async () => L.locs.slice(), destroyLocation: async u => { L.locs = L.locs.filter(l => l.uuid !== u); return true; },
  getOdometer: async () => L.odo, changePace: async m => { L.st.isMoving = m; },
  onMotionChange: on('motion'), onLocation: on('loc'), onProviderChange: on('prov'), onEnabledChange: on('en'),
  deviceSettings: { isIgnoringBatteryOptimizations: async () => true, showIgnoreBatteryOptimizations: async () => ({}), showPowerManager: async () => ({}), show: async () => true },
};
