// VehiX en la nube (gratis para todos): inicio de sesión con código al correo, datos guardados en la cuenta,
// sincronización entre teléfonos, estado de VehiX Pro y pago con Mercado Pago.
(function () {
  const CFG = window.VEHIX_CFG || {};
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) return;
  const st = { misRep: [], admRep: [], repFiltro: 'abiertos', modo: 'entrar', ajustes: null, avisos: [], admin: false, adm: null, admAvisos: [], admMsg: '', admCargando: false, listo: false, sesion: null, correo: '', nombre: '', esperandoCodigo: false, msg: '', ultima: null, ocupado: false };
  let sb = null, tSubir = null;
  const app = () => window.vehixApp;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pintar = () => { try { app() && app().render(); } catch (e) {} };
  const aviso = m => { st.msg = m; pintar(); };
  // mensaje sin volver a dibujar la pantalla (no borra lo que la persona escribió)
  const avisoSuave = m => { st.msg = m; const e = document.querySelector('.msg[role=status]'); if (e) e.textContent = m; else pintar(); };
  const val = sel => (document.querySelector(sel)?.value || '').trim();
  function cargar(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('sin internet')); document.head.appendChild(s); }); }

  async function leerNube() {
    const { data, error } = await sb.from('respaldos').select('datos,updated_at').eq('user_id', st.sesion.user.id).maybeSingle();
    if (error) throw error;
    return data ? data.datos : null;
  }
  async function subir() {
    if (!st.sesion || !app() || !app().sesion()) return;
    const { error } = await sb.from('respaldos').upsert({ user_id: st.sesion.user.id, datos: app().datos(), updated_at: new Date().toISOString() });
    if (!error) st.ultima = new Date();
  }
  const cop = n => '$' + Math.round(+n || 0).toLocaleString('es-CO');
  const fC = f => f ? new Date(f).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const VISTOS = 'vehix-avisos-vistos';
  const vistos = () => { try { return JSON.parse(localStorage.getItem(VISTOS)) || []; } catch (e) { return []; } };
  async function cargarPublico() {
    try {
      const [a, v] = await Promise.all([
        sb.from('ajustes').select('*').eq('id', 1).maybeSingle(),
        sb.from('avisos').select('id,titulo,texto,tipo,creado').eq('activo', true).order('creado', { ascending: false }).limit(5)
      ]);
      if (a.data) { st.ajustes = a.data; app() && app().aplicarAjustes(a.data); }
      if (v.data) st.avisos = v.data;
    } catch (e) {}
  }
  // ---- Estadísticas anónimas de uso (cuántos teléfonos, qué secciones) ----
  const DISP = (() => { try { let d = localStorage.getItem('vehix-disp'); if (!d) { d = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem('vehix-disp', d); } return d; } catch (e) { return ''; } })();
  const PLAT = (() => { const u = navigator.userAgent, std = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (/VehiXAndroid/.test(u)) return 'android-apk'; if (/iPhone|iPad|iPod/.test(u)) return std ? 'iphone-app' : 'iphone-web';
    if (/Android/.test(u)) return std ? 'android-app' : 'android-web'; return 'computador'; })();
  const PEND = 'vehix-uso-pend'; let tUso = null, enviando = false;
  const pend = () => { try { return JSON.parse(localStorage.getItem(PEND)) || {}; } catch (e) { return {}; } };
  function contar(k) { if (!DISP || !k) return; const p = pend(); p[k] = (p[k] || 0) + 1; try { localStorage.setItem(PEND, JSON.stringify(p)); } catch (e) {} clearTimeout(tUso); tUso = setTimeout(enviarUso, 15000); }
  async function enviarUso() {
    if (!sb || enviando || !DISP) return; const p = pend(); if (!Object.keys(p).length) return;
    enviando = true;
    try { const { error } = await sb.rpc('registrar_uso', { p_disp: DISP, p_plat: PLAT, p_ev: p });
      if (!error) { const q = pend(); for (const k in p) { q[k] = (q[k] || 0) - p[k]; if (q[k] <= 0) delete q[k]; } localStorage.setItem(PEND, JSON.stringify(q)); } } catch (e) {}
    enviando = false;
  }
  const SECC = ['inicio', 'alertas', 'tanqueos', 'piezas', 'lujos', 'lavadas', 'historial', 'moto', 'cuenta', 'pro', 'admin'];
  const contarSeccion = () => { const t = location.hash.slice(1) || 'inicio'; if (SECC.includes(t)) contar('sec_' + t); };
  window.addEventListener('vehix:uso', e => contar(String(e.detail || '').slice(0, 32)));
  window.addEventListener('hashchange', contarSeccion);
  async function cargarEstadisticas() { const { data, error } = await sb.rpc('admin_estadisticas'); if (!error) st.est = data; else st.estErr = error.message; }

  const SECC_ADM = [['resumen', '📊', 'Resumen'], ['reportes', '🐞', 'Reportes'], ['usuarios', '👥', 'Usuarios y Pro'], ['avisos', '📣', 'Avisos'], ['pro', '⭐', 'Control de Pro'], ['ajustes', '⚙️', 'Ajustes'], ['cuentas', '⇄', 'Mi cuenta de usuario']];
  // ---- Varias cuentas en el mismo teléfono (cambiar sin cerrar sesión) ----
  const CUENTAS = 'vehix-cuentas';
  const guardadas = () => { try { return JSON.parse(localStorage.getItem(CUENTAS)) || []; } catch (e) { return []; } };
  const guardarLista = L => { try { localStorage.setItem(CUENTAS, JSON.stringify(L.slice(0, 6))); } catch (e) {} };
  function recordarCuenta(ses, extra) {
    if (!ses || !ses.user || !ses.refresh_token) return;
    const L = guardadas().filter(c => c.email !== ses.user.email);
    const prev = guardadas().find(c => c.email === ses.user.email) || {};
    L.unshift({ email: ses.user.email, nombre: (extra && extra.nombre) || prev.nombre || '', admin: extra && 'admin' in extra ? extra.admin : !!prev.admin, at: ses.access_token, rt: ses.refresh_token });
    guardarLista(L);
  }
  async function cambiarCuenta(email) {
    const c = guardadas().find(x => x.email === email);
    if (!c || (st.sesion && st.sesion.user.email === email && app().sesion())) return;
    if (!navigator.onLine) return aviso('Necesitas internet para cambiar de cuenta.');
    st.msg = 'Cambiando a ' + email + '…'; pintar();
    clearTimeout(tSubir);
    try { await subir(); } catch (e) {}
    try { const { data } = await sb.auth.getSession(); if (data.session) recordarCuenta(data.session, { nombre: app().nombre(), admin: st.admin }); } catch (e) {}
    const { data, error } = await sb.auth.setSession({ access_token: c.at, refresh_token: c.rt });
    if (error || !data.session) {
      guardarLista(guardadas().filter(x => x.email !== email));
      st.msg = 'La sesión de ' + email + ' venció. Entra otra vez con el código.'; return pintar();
    }
    st.sesion = data.session; st.adm = null; st.est = null; st.msg = '';
    recordarCuenta(data.session);
    await revisarAdmin();
    let N = null; try { N = await leerNube(); } catch (e) {}
    app().cambiarA(email, c.nombre, N);
    await revisarPro(); await cargarMisReportes().catch(() => {}); pintar();
  }
  async function terminarEntrada() {
    let N = null; try { N = await leerNube(); } catch (e) {}
    await revisarAdmin(); cargarMisReportes().catch(() => {});
    recordarCuenta(st.sesion, { nombre: st.nombre, admin: st.admin });
    const correo = st.sesion.user.email, nombre = st.nombre;
    st.porCodigo = false; st.conectando = false; st.nombre = '';
    app().entrarNube(correo, nombre, N);
    await revisarPro(); await subir(); pintar();
  }
  async function agregarCuenta() {
    clearTimeout(tSubir);
    try { await subir(); } catch (e) {}
    try { const { data } = await sb.auth.getSession(); if (data.session) recordarCuenta(data.session, { nombre: app().nombre(), admin: st.admin }); } catch (e) {}
    try { sb.auth.stopAutoRefresh(); } catch (e) {}   // el cliente viejo no debe renovar la sesión guardada
    try { localStorage.removeItem('vehix-nube'); } catch (e) {}   // deja la sesión guardada en la lista, sin cerrarla
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vehix-nube' } });
    sb.auth.onAuthStateChange((_e, s) => { if (s) { st.sesion = s; recordarCuenta(s); } });
    st.sesion = null; st.admin = false; st.adm = null; st.est = null; st.correo = ''; st.nombre = ''; st.msg = ''; st.esperandoCodigo = false; st.modo = 'entrar';
    app().salirLocal();
  }

  async function cargarMisReportes() {
    if (!st.sesion) { st.misRep = []; return; }
    const { data } = await sb.from('reportes').select('id,tipo,mensaje,estado,respuesta,creado').eq('user_id', st.sesion.user.id).order('creado', { ascending: false }).limit(10);
    st.misRep = data || [];
  }
  async function revisarAdmin() {
    if (!st.sesion) { st.admin = false; return; }
    const { data } = await sb.rpc('es_admin'); st.admin = data === true;
  }
  async function cargarAdmin() {
    if (!st.admin || st.admCargando) return;
    st.admCargando = true;
    const [r, v, rp] = await Promise.all([sb.rpc('admin_resumen'), sb.from('avisos').select('*').order('creado', { ascending: false }).limit(30), sb.from('reportes').select('*').order('creado', { ascending: false }).limit(100), enviarUso().then(cargarEstadisticas)]);
    if (rp && rp.data) st.admRep = rp.data;
    st.admCargando = false;
    if (r.error) st.admMsg = 'No se pudo cargar el resumen: ' + r.error.message; else st.adm = r.data;
    if (v.data) st.admAvisos = v.data;
    pintar();
  }
  async function revisarPro() {
    if (!st.sesion) return;
    const { data, error } = await sb.from('suscripciones').select('estado,plan,pro_hasta').eq('user_id', st.sesion.user.id).maybeSingle();
    if (!error && data && data.pro_hasta) app().setPro(data.pro_hasta, data.plan, data.estado);
  }
  async function alVolver() {  // otro teléfono pudo cambiar los datos, o el admin publicó algo
    try { await cargarPublico(); pintar(); } catch (e) {}
    if (!st.sesion || !app() || !app().sesion()) return;
    try { app().traerNube(await leerNube()); await revisarPro(); await cargarMisReportes(); pintar(); } catch (e) {}
  }

  window.vehixNube = {
    esAdmin: () => st.admin,
    enMantenimiento: () => !!(st.ajustes && st.ajustes.mantenimiento && !st.admin),
    mantHTML() {
      return `<main class="auth"><div class="authbox"><img class="logo" src="logo.png" alt="VehiX" width="128" height="128"><h1>En mantenimiento</h1>
        <p class="mut">${esc(st.ajustes.mensaje_mant)}</p><p class="sm mut">Tus datos están guardados y seguros.</p>
        ${st.sesion ? '' : `<details style="margin-top:20px"><summary class="sm mut">Soy administrador</summary>${this.authHTML()}</details>`}</div></main>`;
    },
    avisosHTML() {
      const ya = vistos(), L = st.avisos.filter(a => !ya.includes(a.id));
      if (!L.length) return '';
      const col = { info: 'var(--acc2)', nuevo: '#3ecf74', importante: '#f2c230' }, ic = { info: 'ℹ️', nuevo: '✨', importante: '⚠️' };
      return L.map(a => `<div class="card" role="status" style="border-color:${col[a.tipo] || col.info};margin-bottom:12px;display:flex;gap:10px;align-items:flex-start">
        <span style="font-size:22px" aria-hidden="true">${ic[a.tipo] || ic.info}</span><span style="flex:1"><b>${esc(a.titulo)}</b>${a.texto ? `<br><span class="sm mut">${esc(a.texto)}</span>` : ''}</span>
        <button class="ghost" data-act="nube:visto|${a.id}" aria-label="Cerrar aviso">✕</button></div>`).join('');
    },
    // Menú del panel: una sección por cada cosa
    adminMenuHTML(chips) {
      const sec = st.admSec || 'resumen', n = st.admRep.filter(r => r.estado === 'nuevo').length;
      const badge = k => k === 'reportes' && n ? `<span class="badge">${n}</span>` : '';
      if (chips) return `<nav class="admChips" aria-label="Secciones del panel">${SECC_ADM.map(([k, i, t]) => `<button class="${sec === k ? 'pri' : 'ghost'}" data-act="nube:admsec|${k}" ${sec === k ? 'aria-current="page"' : ''}>${i} ${t}${badge(k)}</button>`).join('')}</nav>`;
      return SECC_ADM.map(([k, i, t]) => `<a href="#admin" class="${sec === k ? 'on' : ''}" data-act="nube:admsec|${k}"><span aria-hidden="true" style="width:22px;text-align:center">${i}</span><span>${t}</span>${badge(k)}</a>`).join('');
    },
    reportesAdminHTML() {
      const L = st.admRep, f = st.repFiltro, nuevos = L.filter(r => r.estado === 'nuevo').length;
      const V = f === 'todos' ? L : f === 'resueltos' ? L.filter(r => r.estado === 'resuelto') : L.filter(r => r.estado !== 'resuelto');
      const T = { fallo: '🐞 Fallo', sugerencia: '💡 Sugerencia', pago: '💳 Pagos', otro: '💬 Otro' };
      const E = { nuevo: '<span class="tag bad">Nuevo</span>', visto: '<span class="tag info">Visto</span>', resuelto: '<span class="tag ok">Resuelto</span>' };
      const pest = (k, t) => `<button class="${f === k ? 'pri' : 'ghost'}" data-act="nube:admrep|${k}">${t}</button>`;
      return `<div class="between" style="margin-top:20px"><h2 style="margin:0">Reportes de usuarios</h2>${nuevos ? `<span class="tag bad">${nuevos} nuevo${nuevos === 1 ? '' : 's'}</span>` : ''}</div>
      <div class="row" style="gap:6px;margin:10px 0">${pest('abiertos', 'Abiertos')}${pest('resueltos', 'Resueltos')}${pest('todos', 'Todos')}</div>
      ${V.length ? V.map(r => `<div class="card" style="margin-bottom:10px;display:grid;gap:6px;${r.estado === 'nuevo' ? 'border-color:var(--bad)' : ''}">
        <div class="between"><b>${T[r.tipo] || r.tipo}</b>${E[r.estado] || ''}</div>
        <div>${esc(r.mensaje)}</div>
        <div class="sm mut">${esc(r.email || 'sin correo')} · ${fC(r.creado)} · ${esc(r.seccion || '—')} · ${esc(r.plataforma || '')} · v${esc(r.version || '?')}</div>
        ${r.errores ? `<details><summary class="sm mut">Errores técnicos registrados</summary><pre style="white-space:pre-wrap;font-size:12px;margin:6px 0 0">${esc(r.errores)}</pre></details>` : ''}
        ${r.respuesta ? `<div class="sm" style="color:var(--acc2)">Tu respuesta: ${esc(r.respuesta)}</div>` : `<label class="sm">Responder al usuario<input id="rr${r.id}" maxlength="1000" placeholder="Ej. Ya lo arreglamos, actualiza la app."></label>`}
        <div class="row" style="gap:6px">${r.respuesta ? '' : `<button class="pri" data-act="nube:admrepresp|${r.id}">Responder</button>`}${r.estado === 'nuevo' ? `<button class="ghost" data-act="nube:admrepest|${r.id}|visto">Marcar visto</button>` : ''}${r.estado !== 'resuelto' ? `<button class="ghost" data-act="nube:admrepest|${r.id}|resuelto">✓ Resuelto</button>` : ''}<button class="ghost red" data-act="nube:admrepdel|${r.id}" aria-label="Borrar reporte">✕</button></div>
      </div>`).join('') : '<p class="sm mut">No hay reportes aquí.</p>'}`;
    },
    estHTML() {
      const E = st.est;
      if (!E) return st.estErr ? `<p class="sm mut">Estadísticas: ${esc(st.estErr)}</p>` : '';
      const NOM = { 'iphone-app': '📱 iPhone (app instalada)', 'iphone-web': '📱 iPhone (Safari)', 'android-apk': '🤖 Android (APK)', 'android-app': '🤖 Android (app instalada)', 'android-web': '🤖 Android (navegador)', computador: '💻 Computador', web: '🌐 Web',
        inicio: 'Inicio', alertas: 'Alertas', tanqueos: 'Tanqueos', piezas: 'Piezas', lujos: 'Lujos', lavadas: 'Lavadas', historial: 'Historial', moto: 'Vehículos', cuenta: 'Cuenta', pro: 'VehiX Pro', admin: 'Administrador',
        abrir: 'Abrir la app', cambio: 'Registrar cambio', tanqueo: 'Registrar tanqueo', lujo: 'Registrar lujo', lavada: 'Registrar lavada', vehiculo: 'Agregar vehículo', pdf: 'Descargar PDF', prueba: 'Iniciar prueba Pro', 'ver_pago_mes': 'Tocar plan mensual', 'ver_pago_anio': 'Tocar plan anual', moto: 'Vehículos', carro: 'Carros' };
      const barras = (L, clave) => { const mx = Math.max(1, ...L.map(x => x.n)); return L.length ? `<div style="display:grid;gap:8px">${L.slice(0, 8).map(x => `<div><div class="between sm"><span>${esc(NOM[x[clave]] || x[clave])}</span><b class="num">${x.n}</b></div><div style="height:8px;background:var(--line);border-radius:6px;overflow:hidden"><i style="display:block;height:100%;width:${Math.max(3, x.n / mx * 100)}%;background:var(--acc2)"></i></div></div>`).join('')}</div>` : '<p class="sm mut">Todavía sin datos.</p>'; };
      const col = (L) => { const mx = Math.max(1, ...L.map(x => x.n)); return L.length ? `<div style="display:flex;gap:4px;align-items:flex-end;height:70px;margin-top:8px">${L.map(x => `<i title="${esc(x.d)}: ${x.n}" style="flex:1;background:var(--acc2);border-radius:3px 3px 0 0;height:${Math.max(6, x.n / mx * 100)}%"></i>`).join('')}</div>` : '<p class="sm mut">Todavía sin datos.</p>'; };
      const stat = (t, v) => `<div class="stat"><span class="sm mut">${t}</span><b>${v}</b></div>`;
      const R = E.registros || {}, tipos = (E.tipos || []).map(x => ({ ...x, k: x.k === 'carro' ? '🚗 Carros' : '🏍️ Motos' }));
      return `<h2>Estadísticas</h2>
      <div class="stats">${stat('Instalaciones', E.instalaciones)}${stat('Usaron hoy', E.hoy)}${stat('Esta semana', E.semana)}${stat('Este mes', E.mes)}</div>
      <div class="card" style="margin-top:12px"><span class="sm mut">Teléfonos que abrieron la app por día (14 días)</span>${col(E.activosPorDia || [])}</div>
      <div class="card" style="margin-top:12px"><span class="sm mut">Instalaciones nuevas por día (14 días)</span>${col(E.instPorDia || [])}</div>
      <div class="card" style="margin-top:12px"><b>Dónde la usan</b><div style="margin-top:10px">${barras(E.porPlataforma || [], 'p')}</div></div>
      <div class="card" style="margin-top:12px"><b>Secciones más usadas</b> <span class="sm mut">(30 días)</span><div style="margin-top:10px">${barras(E.secciones || [], 'k')}</div></div>
      <div class="card" style="margin-top:12px"><b>Lo que más hacen</b> <span class="sm mut">(30 días)</span><div style="margin-top:10px">${barras(E.acciones || [], 'k')}</div></div>
      <div class="card" style="margin-top:12px"><b>Vehículos registrados</b><div class="stats" style="margin:10px 0">${stat('Vehículos', R.vehiculos || 0)}${stat('Cambios', R.cambios || 0)}${stat('Tanqueos', R.tanqueos || 0)}${stat('Lujos', R.lujos || 0)}</div>${barras(tipos, 'k')}
        <div class="sm mut" style="margin:12px 0 6px">Marcas más comunes</div>${barras(E.marcas || [], 'k')}</div>
      <div class="card" style="margin-top:12px"><b>Usuarios más activos</b> <span class="sm mut">(30 días)</span>${(E.topUsuarios || []).length ? `<ul class="hist" style="margin-top:8px">${E.topUsuarios.map((u, i) => `<li><span class="d">#${i + 1}</span><span>${esc(u.email)}<br><span class="sm mut">${u.dias} día${u.dias === 1 ? '' : 's'} · abrió la app ${u.aperturas} veces</span></span><span></span><span></span></li>`).join('')}</ul>` : '<p class="sm mut">Todavía sin datos.</p>'}</div>`;
    },
    adminHTML() {
      if (!st.admin) return '<h1>Administrador</h1><p class="mut">Solo para la cuenta administradora.</p>';
      if (!st.adm && !st.admCargando && !st.admMsg) setTimeout(cargarAdmin, 0);
      const R = st.adm, aj = st.ajustes || {}, msg = `<div class="msg" role="status">${esc(st.admMsg)}</div>`;
      const stat = (t, v) => `<div class="stat"><span class="sm mut">${t}</span><b>${v}</b></div>`;
      const pd = R ? R.porDia : [], mx = Math.max(1, ...pd.map(x => x.n));
      const estadoPro = u => u.pro_hasta && u.pro_hasta >= new Date().toISOString().slice(0, 10)
        ? `<span class="tag ok">Pro${u.estado === 'regalo' ? ' regalo' : u.estado === 'authorized' ? ' pagando' : u.estado === 'prueba' ? ' prueba' : ''} · hasta ${fC(u.pro_hasta + 'T12:00')}</span>` : '<span class="tag">Gratis</span>';
      const sec = st.admSec || 'resumen', S1 = SECC_ADM.find(x => x[0] === sec) || SECC_ADM[0];
      return `${this.adminMenuHTML(true)}<div class="between" style="margin-top:14px"><h1 style="margin:0">${S1[1]} ${S1[2]}</h1><button class="ghost" data-act="nube:admrecargar" aria-label="Actualizar datos">↻ Actualizar</button></div>${msg}
      ${sec === 'resumen' ? `      ${R ? `<div class="stats" style="margin-top:12px">${stat('Usuarios', R.total)}${stat('Nuevos (7 días)', R.nuevos7)}${stat('Activos (7 días)', R.activos7)}${stat('Con Pro', R.pro)}${stat('Pagando', R.pagando)}</div>
      ${pd.length ? `<div class="card" style="margin-top:12px"><span class="sm mut">Registros por día (últimos 14 días)</span><div style="display:flex;gap:4px;align-items:flex-end;height:70px;margin-top:8px">${pd.map(x => `<i title="${esc(x.d)}: ${x.n}" style="flex:1;background:var(--acc2);border-radius:3px 3px 0 0;height:${Math.max(6, x.n / mx * 100)}%"></i>`).join('')}</div></div>` : ''}` : '<p class="mut">Cargando datos…</p>'}

      ${this.estHTML()}
` : ''}
      ${sec === 'reportes' ? `      ${this.reportesAdminHTML()}
` : ''}
      ${sec === 'usuarios' ? `      <h2>Dar o quitar Pro</h2>
      <div class="card" style="display:grid;gap:10px"><label>Correo del usuario<input id="admCor" type="email" autocapitalize="none" placeholder="correo@ejemplo.com"></label>
        <label>Tiempo<select id="admDias"><option value="7">7 días</option><option value="30" selected>1 mes</option><option value="90">3 meses</option><option value="365">1 año</option><option value="3650">Para siempre (10 años)</option></select></label>
        <div class="acts"><button class="pri" data-act="nube:admdar">⭐ Dar Pro</button><button class="ghost red" data-act="nube:admquitar">Quitar Pro</button></div></div>

      <h2>Usuarios${R ? ` (${R.usuarios.length})` : ''}</h2>
      ${R && R.usuarios.length ? `<ul class="hist">${R.usuarios.map(u => `<li><span class="d">${fC(u.creado)}</span><span>${esc(u.nombre || '—')}<br><span class="sm mut">${esc(u.email)} · ${u.vehiculos} veh. · última vez ${fC(u.ultimo)}</span><br>${estadoPro(u)}</span><span></span>
        <span class="row" style="gap:4px;flex-wrap:nowrap"><button class="ghost" data-act="nube:admdar1|${esc(u.email)}" aria-label="Dar un mes de Pro a ${esc(u.email)}">+1 mes</button></span></li>`).join('')}</ul>` : '<p class="mut">Todavía no hay usuarios.</p>'}` : ''}
      ${sec === 'avisos' ? `      <div class="card" style="display:grid;gap:10px"><label>Título<input id="avTit" maxlength="80" placeholder="Ej. Nueva versión: fotos de facturas"></label>
        <label>Mensaje (opcional)<textarea id="avTxt" maxlength="600" rows="3" placeholder="Qué cambió o qué deben saber"></textarea></label>
        <label>Tipo<select id="avTipo"><option value="nuevo">✨ Novedad</option><option value="info">ℹ️ Información</option><option value="importante">⚠️ Importante</option></select></label>
        <div class="acts"><button class="pri" data-act="nube:avpub">Publicar a todos</button></div></div>
      ${st.admAvisos.length ? `<ul class="hist" style="margin-top:10px">${st.admAvisos.map(a => `<li><span class="d">${fC(a.creado)}</span><span>${esc(a.titulo)}<br><span class="sm mut">${a.activo ? 'Visible' : 'Oculto'}</span></span><span></span>
        <span class="row" style="gap:4px;flex-wrap:nowrap"><button class="ghost" data-act="nube:avact|${a.id}|${a.activo ? 0 : 1}">${a.activo ? 'Ocultar' : 'Mostrar'}</button><button class="ghost red" data-act="nube:avdel|${a.id}" aria-label="Borrar aviso">✕</button></span></li>`).join('')}</ul>` : ''}

` : ''}
      ${sec === 'pro' ? `      <div class="card" style="display:grid;gap:12px">
        <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend class="sm mut" style="margin-bottom:6px">¿Cómo funciona Pro para todos los usuarios?</legend>
        ${[['normal', '⭐ Normal', `Cada cuenta nueva tiene ${aj.prueba_dias ?? 30} días gratis; después se desbloquea pagando o si tú se lo regalas.`],
           ['gratis', '🎉 Gratis para todos', 'Todas las funciones Pro desbloqueadas para todos. No se muestran precios.'],
           ['apagado', '⛔ Apagado', 'Se ocultan las funciones Pro y la pantalla de VehiX Pro. Nadie las ve.']].map(([v, t, d]) =>
          `<label style="display:flex;gap:10px;align-items:flex-start;padding:10px;border:1px solid var(--line);border-radius:12px;${(aj.pro_modo || 'normal') === v ? 'border-color:var(--acc2)' : ''}"><input type="radio" name="proModo" value="${v}" ${(aj.pro_modo || 'normal') === v ? 'checked' : ''} style="width:22px;height:22px;margin-top:2px"><span><b>${t}</b><br><span class="sm mut">${d}</span></span></label>`).join('')}
        </fieldset>
        <div class="sm mut">Funciones de Pro (apágalas para ocultarlas):</div>
        ${[['resumen', '📊 Resumen de gastos'], ['pdf', '📄 Historial en PDF'], ['fotos', '🧾 Fotos de facturas']].map(([k, t]) =>
          `<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="pf_${k}" ${((aj.pro_funciones || {})[k] ?? true) ? 'checked' : ''} style="width:24px;height:24px"> ${t}</label>`).join('')}
        <div class="acts"><button class="pri" data-act="nube:ajpro">Guardar control de Pro</button></div>
      </div>

` : ''}
      ${sec === 'ajustes' ? `      <div class="card" style="display:grid;gap:10px">
        <div class="row" style="gap:10px;flex-wrap:nowrap"><label style="flex:1">Precio mensual<input id="ajMes" type="number" inputmode="numeric" min="0" value="${aj.precio_mes ?? 4900}"></label><label style="flex:1">Precio anual<input id="ajAnio" type="number" inputmode="numeric" min="0" value="${aj.precio_anio ?? 39900}"></label></div>
        <label>Días de prueba gratis<input id="ajPrueba" type="number" inputmode="numeric" min="0" max="60" value="${aj.prueba_dias ?? 30}"></label>
        <label style="display:flex;gap:10px;align-items:center"><input id="ajPagos" type="checkbox" ${aj.pagos ? 'checked' : ''} style="width:24px;height:24px"> Pagos con Mercado Pago encendidos</label>
        <label style="display:flex;gap:10px;align-items:center"><input id="ajMant" type="checkbox" ${aj.mantenimiento ? 'checked' : ''} style="width:24px;height:24px"> App en mantenimiento (solo tú puedes entrar)</label>
        <label>Mensaje de mantenimiento<input id="ajMsg" maxlength="200" value="${esc(aj.mensaje_mant || '')}"></label>
        <div class="acts"><button class="pri" data-act="nube:ajguardar">Guardar ajustes</button></div>
        <p class="sm mut" style="margin:0">Los precios nuevos se aplican a las suscripciones que se creen desde ahora. Los cambios al diseño o funciones de la app los hacemos en el código y se publican en GitHub: el teléfono de cada usuario se actualiza solo al abrir la app.</p></div>

` : ''}
      ${sec === 'cuentas' ? `${this.cuentasHTML()}` : ''}`;
    },
    // Pantalla de inicio de sesión
    authHTML() {
      const msg = `<div class="msg" role="status">${esc(st.msg)}</div>`;
      if (!st.listo) return '<h1>VehiX</h1><p class="mut">Conectando…</p>';
      const legal = `<p class="sm mut" style="margin:0">Al entrar aceptas los <a href="terminos.html" target="_blank" rel="noopener">Términos</a> y autorizas el tratamiento de tus datos según la <a href="privacidad.html" target="_blank" rel="noopener">Política de privacidad</a>.</p>`;
      // Paso 3 (solo la primera vez): crear la contraseña
      if (st.paso === 'clave') return `<h1>${st.recuperar ? 'Crea tu nueva contraseña' : 'Crea tu contraseña'}</h1><p class="mut" style="margin-top:-6px">La usarás para entrar de ahora en adelante (o con ${esc(app()?.bioNombre?.() || 'Face ID')}, si lo activas en Cuenta → Seguridad). El código al correo solo se pide la primera vez.</p>
        <label>Contraseña (mínimo 6)<input id="nbC1" type="password" autocomplete="new-password"></label>
        <label>Repítela<input id="nbC2" type="password" autocomplete="new-password"></label>
        <button class="pri" data-act="nube:crearclave"${st.ocupado ? ' disabled' : ''}>Guardar y entrar</button>${msg}
        ${st.modo !== 'registro' && !st.recuperar ? '<button type="button" class="link sm" data-act="nube:omitirclave">Ya tengo contraseña, entrar sin cambiarla</button>' : ''}`;
      // Paso 2: el código del correo
      if (st.esperandoCodigo) return `<h1>Revisa tu correo</h1><p class="mut" style="margin-top:-6px">Escribe el código que enviamos a <b>${esc(st.correo)}</b>. Puede tardar un minuto; mira también en Spam.</p>
        <label>Código<input id="nbCod" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456"></label>
        <button class="pri" data-act="nube:verificar"${st.ocupado ? ' disabled' : ''}>Continuar</button>${msg}
        <div class="row" style="justify-content:center;gap:8px"><button class="link" data-act="nube:enviar">Enviar otro código</button><button class="link" data-act="nube:otro">Cambiar correo</button></div>`;
      const reg = st.modo === 'registro', codigo = !reg && st.porCodigo;
      const pest = (m, t) => `<button type="button" role="tab" aria-selected="${st.modo === m}" data-act="nube:modo|${m}" style="flex:1;min-height:44px;border-radius:12px;font-weight:700;${st.modo === m ? 'background:var(--acc2);color:#fff;border-color:var(--acc2)' : ''}">${t}</button>`;
      const tabs = `<div role="tablist" aria-label="Entrar o crear cuenta" style="display:flex;gap:8px">${pest('entrar', 'Iniciar sesión')}${pest('registro', 'Registrarme')}</div>`;
      const correo = `<label>Correo electrónico<input id="nbCorreo" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="tucorreo@ejemplo.com" value="${esc(st.correo || app()?.correo() || '')}"></label>`;
      if (reg) return `${tabs}<h1>Crea tu cuenta</h1><p class="mut" style="margin-top:-6px">Es gratis. Al tocar Crear cuenta te enviamos un código a tu correo para verificarlo.</p>
        <label>Tu nombre<input id="nbNombre" autocomplete="name" value="${esc(st.nombre)}"></label>${correo.replace('Correo electrónico', 'Correo electrónico (será tu usuario)')}
        <label>Contraseña (mínimo 6)<input id="nbR1" type="password" autocomplete="new-password"></label>
        <label>Repite la contraseña<input id="nbR2" type="password" autocomplete="new-password"></label>
        <button class="pri" data-act="nube:enviar"${st.ocupado ? ' disabled' : ''}>Crear cuenta</button>${msg}${legal}`;
      if (codigo) return `${tabs}<h1>${st.recuperar ? 'Recupera tu contraseña' : 'Entrar con código'}</h1><p class="mut" style="margin-top:-6px">${st.recuperar ? 'Te enviamos un código a tu correo y luego creas una contraseña nueva.' : 'Para la primera vez en este teléfono. Después de entrar creas tu contraseña.'}</p>
        ${correo}<button class="pri" data-act="nube:enviar"${st.ocupado ? ' disabled' : ''}>Enviarme el código</button>${msg}
        <button type="button" class="link" data-act="nube:concodigo|0">← Entrar con contraseña</button>${legal}`;
      // Iniciar sesión: cuentas guardadas (Face ID / huella) + correo y contraseña
      const L = guardadas(), conBio = e => app()?.bioPara?.(e);
      const lista = L.length ? `<div class="card" style="display:grid;gap:4px;padding:10px 14px"><span class="sm mut">Cuentas en este teléfono</span>${L.map(c => `<div class="between" style="gap:8px;padding:6px 0;border-top:1px solid var(--line)">
          <button type="button" class="link" data-act="nube:usar|${esc(c.email)}" style="text-align:left;padding:0"><b>${c.admin ? '🛠️' : '👤'} ${esc(c.nombre || c.email.split('@')[0])}</b><br><span class="sm mut">${esc(c.email)}</span></button>
          <span class="row" style="gap:4px;flex-wrap:nowrap">${conBio(c.email) ? `<button class="pri" data-act="nube:bio|${esc(c.email)}">${esc(app().bioNombre())}</button>` : ''}<button class="ghost" data-act="nube:olvidar|${esc(c.email)}" aria-label="Quitar ${esc(c.email)} de este teléfono">✕</button></span></div>`).join('')}</div>` : '';
      return `${tabs}<h1>Bienvenido de nuevo</h1>${lista}
        ${correo}<label>Contraseña<input id="nbClave" type="password" autocomplete="current-password"></label>
        <button class="pri" data-act="nube:clave"${st.ocupado ? ' disabled' : ''}>Entrar</button>${msg}
        <div style="display:grid;gap:2px;justify-items:center"><button type="button" class="link" data-act="nube:olvide">¿Olvidaste tu contraseña?</button>
        <button type="button" class="link sm" data-act="nube:concodigo|1">¿Primera vez en este teléfono? Entrar con código</button></div>${legal}`;
    },
    // Para quien ya usaba VehiX en este teléfono sin cuenta en la nube
    conectarHTML() {
      if ((st.sesion && st.paso !== 'clave') || !st.listo) return '';
      st.porCodigo = true; st.modo = 'entrar';
      return `<div class="card" style="border-color:var(--acc2);display:grid;gap:10px;margin-bottom:16px"><b>☁️ Guarda tus datos en tu cuenta (gratis)</b><span class="sm mut" style="margin-top:-6px">Así no se pierden si cambias o pierdes el teléfono. Se suben los datos que ya tienes aquí.</span>${this.authHTML().replace(/<div role="tablist"[\s\S]*?<\/div>/, '').replace(/<h1>[^<]*<\/h1>/, '').replace(/<p class="mut" style="margin-top:-6px">[\s\S]*?<\/p>/, '').replace(/<button type="button" class="link" data-act="nube:concodigo\|0">[^<]*<\/button>/, '').replace(/<p class="sm mut" style="margin:0">Al entrar[\s\S]*?<\/p>/, '')}</div>`;
    },
    conectado: () => !!st.sesion,
    cambiarClaveHTML() {
      if (!st.sesion) return '';
      return `<h3 style="margin:16px 0 8px">Cambiar contraseña</h3><div class="card" style="display:grid;gap:10px">
        <div class="g2"><label>Nueva contraseña<input id="ncC1" type="password" autocomplete="new-password"></label><label>Repítela<input id="ncC2" type="password" autocomplete="new-password"></label></div>
        <div class="msg">${esc(st.claveMsg || '')}</div><div><button data-act="nube:nuevaclave">Cambiar</button></div></div>`;
    },
    // Verificación antes de borrar la cuenta: código al correo de la cuenta
    async codigoBorrar() {
      if (!st.sesion) return 'Inicia sesión primero.';
      if (!navigator.onLine) return 'Necesitas internet.';
      const { error } = await sb.auth.signInWithOtp({ email: st.sesion.user.email, options: { shouldCreateUser: false } });
      if (error) return /rate|seconds/i.test(error.message) ? 'Espera un minuto antes de pedir otro código.' : 'No se pudo enviar el código: ' + error.message;
      return 'ok';
    },
    async verificarBorrar(codigo) {
      if (!st.sesion) return 'Inicia sesión primero.';
      const { data, error } = await sb.auth.verifyOtp({ email: st.sesion.user.email, token: codigo, type: 'email' });
      if (error || !data.session) return 'Código incorrecto o vencido. Pide otro.';
      st.sesion = data.session; return 'ok';
    },
    // Formulario para reportar un fallo o enviar una sugerencia
    reporteForm(seccion) {
      st.repSec = seccion;
      return `<div class="ov" role="dialog" aria-modal="true" aria-label="Reportar un problema"><div class="dlg" style="display:grid;gap:12px"><h2 style="margin:0">🐞 Reportar un problema</h2>
        <label>¿Qué tipo de reporte es?<select id="repTipo"><option value="fallo">Algo no funciona (fallo)</option><option value="sugerencia">Tengo una idea o sugerencia</option><option value="pago">Problema con pagos o VehiX Pro</option><option value="otro">Otro</option></select></label>
        <label>Cuéntanos qué pasó<textarea id="repMsg" maxlength="1500" rows="5" placeholder="Ej. Al guardar un tanqueo se queda cargando. Pasó en Tanqueos, hoy a las 3 p.m."></textarea></label>
        ${st.sesion ? '' : `<label>Tu correo (para responderte)<input id="repCorreo" type="email" autocapitalize="none"></label>`}
        <p class="sm mut" style="margin:0">Se envía también la sección (${esc(seccion)}), la versión de la app y el tipo de teléfono para ayudarnos a encontrar el fallo. No se envían tus datos de vehículos.</p>
        <div class="msg" role="status">${esc(st.repMsg || '')}</div>
        <div class="acts"><button class="pri" data-act="nube:repenviar">Enviar reporte</button><button type="button" class="ghost" data-act="cerrar">Cancelar</button></div></div></div>`;
    },
    misReportesHTML() {
      if (!st.misRep.length) return '';
      const E = { nuevo: '<span class="tag">Recibido</span>', visto: '<span class="tag info">En revisión</span>', resuelto: '<span class="tag ok">Resuelto</span>' };
      return `<div class="sm mut" style="margin-top:6px">Tus reportes</div><ul class="hist">${st.misRep.map(r => `<li><span class="d">${fC(r.creado)} ${E[r.estado || 'nuevo'] || ''}</span><span>${esc(r.mensaje.slice(0, 120))}${r.respuesta ? `<br><span class="sm" style="color:var(--acc2)">Respuesta: ${esc(r.respuesta)}</span>` : ''}</span></li>`).join('')}</ul>`;
    },
    repNuevos: () => st.admRep.filter(r => r.estado === 'nuevo').length,
    // Borra la cuenta en la nube (datos, suscripción y usuario). Devuelve 'ok' o un mensaje de error.
    async eliminarCuenta() {
      if (!st.sesion) return 'ok';
      if (!navigator.onLine) return 'Necesitas internet para eliminar tu cuenta.';
      clearTimeout(tSubir);
      const yo = st.sesion.user.email;
      const { error } = await sb.rpc('borrar_mi_cuenta');
      if (error) return 'No se pudo eliminar: ' + error.message;
      try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
      guardarLista(guardadas().filter(c => c.email !== yo));
      st.sesion = null; st.admin = false; st.adm = null; st.correo = ''; st.nombre = ''; st.msg = '';
      return 'ok';
    },
    // Cuentas guardadas en este teléfono
    cuentasHTML() {
      if (!st.sesion) return '';
      const yo = st.sesion.user.email, L = guardadas();
      return `<div class="card" style="display:grid;gap:8px;margin-bottom:16px">
        ${L.map(c => `<div class="between" style="gap:8px;padding:8px 0;border-top:1px solid var(--line)"><span>${c.admin ? '🛠️' : '👤'} ${esc(c.nombre || c.email.split('@')[0])}<br><span class="sm mut">${esc(c.email)}</span></span>
          ${c.email === yo ? '<span class="tag ok">En uso</span>' : `<button class="pri" data-act="nube:cambiar|${esc(c.email)}">Cambiar</button>`}</div>`).join('')}
        <button class="ghost" data-act="nube:agregar">+ Agregar otra cuenta</button>
        <span class="sm mut">Cambia entre tus cuentas sin cerrar sesión, por ejemplo tu cuenta personal y la de administrador. Cada una guarda sus propios datos.</span>
        <div class="msg" role="status">${esc(st.msg)}</div></div>`;
    },
    // Tarjeta en la pantalla VehiX Pro
    html() {
      if (!st.sesion) return '';
      return `<p class="sm mut" style="text-align:center">Cuenta: ${esc(st.sesion.user.email)} · tus datos se guardan en tu cuenta${st.ultima ? ' (última copia ' + st.ultima.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) + ')' : ''}.</p>`;
    },
    async accion(k) {
      try {
        const [cmd, a1, a2] = String(k).split('|');
        const admRes = async (p, ok) => { const { error } = await p; st.admMsg = error ? 'Error: ' + error.message : ok; if (!error) { st.adm = null; await Promise.all([cargarAdmin(), cargarPublico()]); } pintar(); };
        if (cmd === 'repenviar') {
          const m = (document.querySelector('#repMsg')?.value || '').trim();
          const msgEl = document.querySelector('.dlg .msg');
          const decir = t => { if (msgEl) msgEl.textContent = t; };
          if (m.length < 5) return decir('Cuéntanos un poco más (mínimo 5 letras).');
          const correo = st.sesion ? st.sesion.user.email : val('#repCorreo').toLowerCase();
          if (!st.sesion && correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return decir('Revisa tu correo.');
          decir('Enviando…');
          const fila = { tipo: val('#repTipo') || 'fallo', mensaje: m.slice(0, 1500), email: correo || null, seccion: String(st.repSec || '').slice(0, 40),
            version: app().version(), plataforma: app().plataforma(), equipo: navigator.userAgent.slice(0, 300), errores: (window.__vehixErrores || []).join('\n').slice(0, 2000) };
          if (st.sesion) fila.user_id = st.sesion.user.id;
          const { error } = await sb.from('reportes').insert(fila);
          if (error) return decir(navigator.onLine ? 'No se pudo enviar: ' + error.message : 'Sin internet. Intenta de nuevo cuando tengas señal.');
          app().cerrarModal(); await cargarMisReportes();
          return aviso('¡Gracias! Recibimos tu reporte y lo vamos a revisar.');
        }
        if (cmd === 'cambiar') return cambiarCuenta(a1);
        if (cmd === 'agregar') return agregarCuenta();
        if (cmd === 'visto') { const ya = vistos(); ya.push(+a1); try { localStorage.setItem(VISTOS, JSON.stringify(ya.slice(-50))); } catch (e) {} return pintar(); }
        if (cmd.startsWith('adm') || cmd.startsWith('av') || cmd.startsWith('aj')) {
          if (!st.admin) return;
          if (cmd === 'admrecargar') { st.adm = null; st.admMsg = ''; await Promise.all([cargarAdmin(), cargarPublico()]); return pintar(); }
          if (cmd === 'admdar' || cmd === 'admdar1') {
            const c = cmd === 'admdar1' ? a1 : val('#admCor'), d = cmd === 'admdar1' ? 30 : +val('#admDias');
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) { st.admMsg = 'Escribe el correo del usuario.'; return pintar(); }
            return admRes(sb.rpc('admin_dar_pro', { correo: c, dias: d }), `Listo: ${c} tiene Pro ${d} días más.`);
          }
          if (cmd === 'admquitar') {
            const c = val('#admCor'); if (!c) { st.admMsg = 'Escribe el correo del usuario.'; return pintar(); }
            if (!confirm('¿Quitar Pro a ' + c + '?')) return;
            return admRes(sb.rpc('admin_quitar_pro', { correo: c }), `Listo: ${c} ya no tiene Pro.`);
          }
          if (cmd === 'avpub') {
            const t = val('#avTit'); if (!t) { st.admMsg = 'Escribe el título del aviso.'; return pintar(); }
            return admRes(sb.from('avisos').insert({ titulo: t, texto: val('#avTxt'), tipo: val('#avTipo') || 'info' }), 'Aviso publicado: todos lo verán al abrir la app.');
          }
          if (cmd === 'avact') return admRes(sb.from('avisos').update({ activo: a2 === '1' }).eq('id', +a1), a2 === '1' ? 'Aviso visible.' : 'Aviso oculto.');
          if (cmd === 'avdel') { if (!confirm('¿Borrar este aviso?')) return; return admRes(sb.from('avisos').delete().eq('id', +a1), 'Aviso borrado.'); }
          if (cmd === 'admsec') { st.admSec = a1; st.admMsg = ''; try { app().cerrarMenu(); } catch (e) {} window.scrollTo(0, 0); return pintar(); }
          if (cmd === 'admrep') { st.repFiltro = a1; return pintar(); }
          if (cmd === 'admrepest') return admRes(sb.from('reportes').update({ estado: a2, actualizado: new Date().toISOString() }).eq('id', +a1), a2 === 'resuelto' ? 'Reporte marcado como resuelto.' : 'Reporte marcado como visto.');
          if (cmd === 'admrepresp') {
            const t = (document.querySelector('#rr' + a1)?.value || '').trim(); if (!t) { st.admMsg = 'Escribe la respuesta.'; return pintar(); }
            return admRes(sb.from('reportes').update({ respuesta: t.slice(0, 1000), estado: 'resuelto', actualizado: new Date().toISOString() }).eq('id', +a1), 'Respuesta enviada: el usuario la verá en Cuenta.');
          }
          if (cmd === 'admrepdel') { if (!confirm('¿Borrar este reporte?')) return; return admRes(sb.from('reportes').delete().eq('id', +a1), 'Reporte borrado.'); }
          if (cmd === 'ajpro') {
            const modo = document.querySelector('input[name=proModo]:checked')?.value || 'normal';
            const f = {}; ['resumen', 'pdf', 'fotos'].forEach(k => { f[k] = !!document.querySelector('#pf_' + k)?.checked; });
            if (modo === 'apagado' && !confirm('¿Apagar VehiX Pro para todos? Nadie verá las funciones Pro hasta que lo vuelvas a encender.')) return;
            const txt = { normal: 'Pro en modo normal.', gratis: 'Pro gratis para todos.', apagado: 'Pro apagado para todos.' }[modo];
            return admRes(sb.from('ajustes').update({ pro_modo: modo, pro_funciones: f, actualizado: new Date().toISOString() }).eq('id', 1), txt + ' Se aplica al abrir la app.');
          }
          if (cmd === 'ajguardar') {
            const n = sel => Math.max(0, Math.round(+val(sel) || 0));
            const d = { precio_mes: n('#ajMes'), precio_anio: n('#ajAnio'), prueba_dias: Math.min(60, n('#ajPrueba')), pagos: !!document.querySelector('#ajPagos')?.checked,
              mantenimiento: !!document.querySelector('#ajMant')?.checked, mensaje_mant: val('#ajMsg') || 'Estamos mejorando VehiX. Vuelve en unos minutos.', actualizado: new Date().toISOString() };
            if (!d.precio_mes || !d.precio_anio) { st.admMsg = 'Los precios no pueden quedar en cero.'; return pintar(); }
            return admRes(sb.from('ajustes').update(d).eq('id', 1), 'Ajustes guardados. Se aplican al abrir la app.');
          }
          return;
        }
        if (cmd === 'concodigo') { st.porCodigo = a1 === '1'; st.recuperar = false; st.msg = ''; return pintar(); }
        if (cmd === 'omitirclave') { st.paso = ''; return terminarEntrada(); }
        if (cmd === 'olvide') { st.correo = val('#nbCorreo').toLowerCase() || st.correo; st.porCodigo = true; st.recuperar = true; st.msg = ''; return pintar(); }
        if (cmd === 'nuevaclave') {
          const a = document.querySelector('#ncC1')?.value || '', b = document.querySelector('#ncC2')?.value || '';
          if (a.length < 6) { st.claveMsg = 'Mínimo 6 caracteres.'; return pintar(); }
          if (a !== b) { st.claveMsg = 'Las contraseñas no coinciden.'; return pintar(); }
          const { error } = await sb.auth.updateUser({ password: a });
          st.claveMsg = error ? 'No se pudo cambiar: ' + error.message : 'Contraseña cambiada.'; return pintar();
        }
        if (cmd === 'usar') { st.correo = a1; st.porCodigo = false; st.msg = ''; pintar(); setTimeout(() => document.querySelector('#nbClave')?.focus(), 50); return; }
        if (cmd === 'olvidar') { if (!confirm('¿Quitar ' + a1 + ' de este teléfono?')) return; guardarLista(guardadas().filter(c => c.email !== a1)); return pintar(); }
        if (cmd === 'bio') {
          try { await app().bioVerificarPara(a1); } catch (e) { return aviso(e && e.name === 'NotAllowedError' ? 'No se pudo verificar. Intenta otra vez o usa tu contraseña.' : 'No se pudo usar ' + app().bioNombre() + ': ' + (e && e.message || e)); }
          return cambiarCuenta(a1, true);
        }
        if (cmd === 'clave') {
          const c = val('#nbCorreo').toLowerCase(), pw = document.querySelector('#nbClave')?.value || '';
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) || !pw) return aviso('Escribe tu correo y tu contraseña.');
          st.correo = c; st.ocupado = true; aviso('Entrando…');
          const { data, error } = await sb.auth.signInWithPassword({ email: c, password: pw });
          st.ocupado = false;
          if (error || !data.session) return aviso('Correo o contraseña incorrectos. Si nunca creaste contraseña, entra con código.');
          st.sesion = data.session; st.msg = '';
          if (document.querySelector('#nbClave')) document.querySelector('#nbClave').value = '';
          return terminarEntrada();
        }
        if (cmd === 'modo') { st.recuperar = false; st.modo = a1 === 'registro' ? 'registro' : 'entrar'; st.msg = ''; return pintar(); }
        if (k === 'enviar') {
          const yaUsa = !!(app() && app().sesion()); // ya usa VehiX en este teléfono y conecta su correo
          const c = (val('#nbCorreo') || st.correo).toLowerCase(), reg = yaUsa || st.modo === 'registro';
          if (document.querySelector('#nbNombre')) st.nombre = val('#nbNombre'); if (document.querySelector('#nbCorreo')) st.correo = c;   // no borrar lo escrito si hay un error
          if (reg && !yaUsa && !st.esperandoCodigo && !val('#nbNombre')) return avisoSuave('Escribe tu nombre.');
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return avisoSuave('Escribe un correo válido.');
          if (reg && !yaUsa && !st.esperandoCodigo) {   // registro: la contraseña se pide aquí y se guarda al verificar el código
            const p1 = document.querySelector('#nbR1')?.value || '', p2 = document.querySelector('#nbR2')?.value || '';
            if (p1.length < 6) return avisoSuave('La contraseña debe tener mínimo 6 caracteres.');
            if (p1 !== p2) return avisoSuave('Las contraseñas no coinciden.');
            st.pwPend = p1;
          }
          st.correo = c; st.nombre = val('#nbNombre') || st.nombre; st.ocupado = true; aviso('Enviando el código…');
          const { error } = await sb.auth.signInWithOtp({ email: c, options: { shouldCreateUser: reg } });
          st.ocupado = false;
          if (error && /signup|not allowed|not found/i.test(error.message)) { st.modo = 'registro'; return aviso('Ese correo todavía no tiene cuenta. Escribe tu nombre y toca Crear cuenta.'); }
          if (error) return aviso(/rate|seconds/i.test(error.message) ? 'Espera un minuto antes de pedir otro código.' : 'No se pudo enviar el código. Revisa tu conexión.');
          st.esperandoCodigo = true; return aviso('');
        }
        if (k === 'verificar') {
          const t = val('#nbCod').replace(/\D/g, '');
          if (t.length < 6) return aviso('Escribe el código completo.');
          st.ocupado = true; aviso('Verificando…');
          const { data, error } = await sb.auth.verifyOtp({ email: st.correo, token: t, type: 'email' });
          st.ocupado = false;
          if (error || !data.session) return aviso('Código incorrecto o vencido. Pide otro.');
          st.sesion = data.session; st.esperandoCodigo = false; st.msg = '';
          if (st.pwPend) {   // registro: guarda la contraseña que escribió al crear la cuenta
            const { error: e2 } = await sb.auth.updateUser({ password: st.pwPend });
            st.pwPend = '';
            if (e2) { st.paso = 'clave'; return aviso('Tu correo quedó verificado, pero no se guardó la contraseña. Escríbela otra vez.'); }
            return terminarEntrada();
          }
          if (!st.conectando) { st.paso = 'clave'; return pintar(); }   // entró con código: crea o confirma su contraseña
          return terminarEntrada();
        }
        if (k === 'crearclave') {
          const a = document.querySelector('#nbC1')?.value || '', b = document.querySelector('#nbC2')?.value || '';
          if (a.length < 6) return avisoSuave('La contraseña debe tener mínimo 6 caracteres.');
          if (a !== b) return avisoSuave('Las contraseñas no coinciden.');
          st.ocupado = true; aviso('Guardando…');
          const { error } = await sb.auth.updateUser({ password: a });
          st.ocupado = false;
          if (error) return aviso('No se pudo guardar la contraseña: ' + error.message);
          st.paso = ''; st.recuperar = false; return terminarEntrada();
        }
        if (k === 'otro') { st.esperandoCodigo = false; st.pwPend = ''; st.msg = ''; return pintar(); }
      } catch (e) { st.ocupado = false; aviso('Sin conexión. Intenta de nuevo.'); }
    },
    // Cerrar sesión: guarda en la nube y deja este teléfono limpio para otra persona
    // Cerrar sesión: guarda en la nube y deja la cuenta guardada (bloqueada) para volver con contraseña o Face ID
    async salir() { st.modo = 'entrar'; st.porCodigo = false; return agregarCuenta(); }
  };

  window.vehixIniciarPago = async function (plan) {
    if (!st.sesion) return aviso('Inicia sesión con tu correo para suscribirte.');
    aviso('Abriendo Mercado Pago…');
    const { data, error } = await sb.functions.invoke('crear-suscripcion', { body: { plan } });
    if (error || !data?.init_point) return aviso('No se pudo iniciar el pago. Intenta de nuevo en un momento.');
    location.href = data.init_point;
  };

  window.addEventListener('vehix:guardado', () => { clearTimeout(tSubir); tSubir = setTimeout(subir, 3000); });
  window.addEventListener('pagehide', () => { if (tSubir) { clearTimeout(tSubir); subir(); } enviarUso(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') enviarUso(); });
  window.addEventListener('focus', alVolver);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') alVolver(); });

  cargar('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js').then(async () => {
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vehix-nube' } });
    const { data } = await sb.auth.getSession(); st.sesion = data.session;
    await Promise.all([cargarPublico(), revisarAdmin().catch(() => {})]); st.listo = true;
    contar('abrir'); contarSeccion(); enviarUso(); cargarMisReportes().then(pintar).catch(() => {});
    sb.auth.onAuthStateChange((_e, s) => { if (s) { st.sesion = s; recordarCuenta(s); } });
    pintar();
    if (st.sesion && app() && app().sesion()) { await alVolver(); subir(); }
  }).catch(() => { st.listo = true; st.msg = 'Sin internet: conéctate para entrar.'; pintar(); });
})();
