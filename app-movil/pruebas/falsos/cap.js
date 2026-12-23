export const Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true };
const n = window.__notis = [];
export const LocalNotifications = { checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), schedule: async o => { n.push(...o.notifications); }, getPending: async () => ({ notifications: [] }), cancel: async () => { }, addListener: () => ({}) };
export const Share = { share: async () => { } };
export const Filesystem = { writeFile: async () => ({ uri: 'file://x' }) };
export const Directory = { Cache: 'CACHE' };
export const App = { addListener: (n, cb) => { (window.__app = window.__app || {})[n] = cb; return {}; }, minimizeApp: () => { } };
export const Preferences = { set: async o => { window.__prefs = o; } };
