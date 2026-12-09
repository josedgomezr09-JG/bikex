// VehiX en la nube (gratis para todos): inicio de sesión con código al correo, datos guardados en la cuenta,
// sincronización entre teléfonos, estado de VehiX Pro y pago con Mercado Pago.
(function () {
  const CFG = window.VEHIX_CFG || {};
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) return;
  const st = { listo: false, sesion: null, correo: '', nombre: '', esperandoCodigo: false, msg: '', ultima: null, ocupado: false };
  let sb = null, tSubir = null;
  const app = () => window.vehixApp;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pintar = () => { try { app() && app().render(); } catch (e) {} };
  const aviso = m => { st.msg = m; pintar(); };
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
  async function revisarPro() {
    if (!st.sesion) return;
    const { data, error } = await sb.from('suscripciones').select('estado,plan,pro_hasta').eq('user_id', st.sesion.user.id).maybeSingle();
    if (!error && data && data.pro_hasta) app().setPro(data.pro_hasta, data.plan, data.estado);
  }
  async function alVolver() {  // otro teléfono pudo cambiar los datos
    if (!st.sesion || !app() || !app().sesion()) return;
    try { app().traerNube(await leerNube()); await revisarPro(); } catch (e) {}
  }

  window.vehixNube = {
    // Pantalla de inicio de sesión
    authHTML() {
      const msg = `<div class="msg" role="status">${esc(st.msg)}</div>`;
      if (!st.listo) return '<h1>VehiX</h1><p class="mut">Conectando…</p>';
      if (!st.esperandoCodigo) return `<h1>Entra a VehiX</h1><p class="mut" style="margin-top:-6px">Te enviamos un código a tu correo. No necesitas contraseña.</p>
        <label>Correo electrónico<input id="nbCorreo" type="email" inputmode="email" autocomplete="email" autocapitalize="none" placeholder="tucorreo@ejemplo.com" value="${esc(st.correo || app()?.correo() || '')}"></label>
        <label>Tu nombre (solo la primera vez)<input id="nbNombre" autocomplete="name" value="${esc(st.nombre)}"></label>
        <button class="pri" data-act="nube:enviar"${st.ocupado ? ' disabled' : ''}>Enviarme el código</button>${msg}
        <p class="sm mut" style="margin:0">Al entrar aceptas los <a href="terminos.html" target="_blank" rel="noopener">Términos</a> y autorizas el tratamiento de tus datos según la <a href="privacidad.html" target="_blank" rel="noopener">Política de privacidad</a>.</p>`;
      return `<h1>Revisa tu correo</h1><p class="mut" style="margin-top:-6px">Escribe el código que enviamos a <b>${esc(st.correo)}</b>. Puede tardar un minuto; mira también en Spam.</p>
        <label>Código<input id="nbCod" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456"></label>
        <button class="pri" data-act="nube:verificar"${st.ocupado ? ' disabled' : ''}>Entrar</button>${msg}
        <div class="row" style="justify-content:center;gap:8px"><button class="link" data-act="nube:enviar">Enviar otro código</button><button class="link" data-act="nube:otro">Cambiar correo</button></div>`;
    },
    // Para quien ya usaba VehiX en este teléfono sin cuenta en la nube
    conectarHTML() {
      if (st.sesion || !st.listo) return '';
      return `<div class="card" style="border-color:var(--acc2);display:grid;gap:10px;margin-bottom:16px"><b>☁️ Guarda tus datos en tu cuenta (gratis)</b><span class="sm mut" style="margin-top:-6px">Así no se pierden si cambias o pierdes el teléfono. Se suben los datos que ya tienes aquí.</span>${this.authHTML().replace(/<h1>[^<]*<\/h1>/, '').replace(/<label>Tu nombre[\s\S]*?<\/label>/, '')}</div>`;
    },
    // Tarjeta en la pantalla VehiX Pro
    html() {
      if (!st.sesion) return '';
      return `<p class="sm mut" style="text-align:center">Cuenta: ${esc(st.sesion.user.email)} · tus datos se guardan en tu cuenta${st.ultima ? ' (última copia ' + st.ultima.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) + ')' : ''}.</p>`;
    },
    async accion(k) {
      try {
        if (k === 'enviar') {
          const c = (val('#nbCorreo') || st.correo).toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) return aviso('Escribe un correo válido.');
          st.correo = c; st.nombre = val('#nbNombre') || st.nombre; st.ocupado = true; aviso('Enviando el código…');
          const { error } = await sb.auth.signInWithOtp({ email: c, options: { shouldCreateUser: true } });
          st.ocupado = false;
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
          let N = null; try { N = await leerNube(); } catch (e) {}
          app().entrarNube(st.correo, st.nombre, N);
          await revisarPro(); await subir(); return pintar();
        }
        if (k === 'otro') { st.esperandoCodigo = false; st.msg = ''; return pintar(); }
      } catch (e) { st.ocupado = false; aviso('Sin conexión. Intenta de nuevo.'); }
    },
    // Cerrar sesión: guarda en la nube y deja este teléfono limpio para otra persona
    async salir() {
      clearTimeout(tSubir);
      try { await subir(); } catch (e) {}
      try { await sb.auth.signOut(); } catch (e) {}
      st.sesion = null; st.correo = ''; st.nombre = ''; st.msg = '';
      app().salirLocal();
    }
  };

  window.vehixIniciarPago = async function (plan) {
    if (!st.sesion) return aviso('Inicia sesión con tu correo para suscribirte.');
    aviso('Abriendo Mercado Pago…');
    const { data, error } = await sb.functions.invoke('crear-suscripcion', { body: { plan } });
    if (error || !data?.init_point) return aviso('No se pudo iniciar el pago. Intenta de nuevo en un momento.');
    location.href = data.init_point;
  };

  window.addEventListener('vehix:guardado', () => { clearTimeout(tSubir); tSubir = setTimeout(subir, 3000); });
  window.addEventListener('pagehide', () => { if (tSubir) { clearTimeout(tSubir); subir(); } });
  window.addEventListener('focus', alVolver);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') alVolver(); });

  cargar('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js').then(async () => {
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vehix-nube' } });
    const { data } = await sb.auth.getSession(); st.sesion = data.session; st.listo = true;
    sb.auth.onAuthStateChange((_e, s) => { if (s) st.sesion = s; });
    pintar();
    if (st.sesion && app() && app().sesion()) { await alVolver(); subir(); }
  }).catch(() => { st.listo = true; st.msg = 'Sin internet: conéctate para entrar.'; pintar(); });
})();
