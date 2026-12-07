// VehiX Pro en la nube: cuenta con código al correo, estado de la suscripción, pago con Mercado Pago y copia en la nube.
(function () {
  const CFG = window.VEHIX_CFG || {};
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) return;
  const st = { listo: false, sesion: null, correo: '', esperandoCodigo: false, msg: '', subiendo: false, ultima: null };
  let sb = null, tSubir = null;
  const app = () => window.vehixApp;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pintar = () => { try { app() && app().render(); } catch (e) {} };
  const aviso = m => { st.msg = m; pintar(); };
  function cargar(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('sin internet')); document.head.appendChild(s); }); }

  async function revisarPro() {
    if (!st.sesion) return;
    const { data, error } = await sb.from('suscripciones').select('estado,plan,pro_hasta').eq('user_id', st.sesion.user.id).maybeSingle();
    if (error) return;
    if (data && data.pro_hasta) app().setPro(data.pro_hasta, data.plan, data.estado);
    pintar();
  }
  async function subir() {
    if (!st.sesion || !app() || app().proInfo()?.tipo !== 'pro') return;
    st.subiendo = true;
    const { error } = await sb.from('respaldos').upsert({ user_id: st.sesion.user.id, datos: app().datos(), updated_at: new Date().toISOString() });
    st.subiendo = false;
    if (!error) st.ultima = new Date();
  }

  window.vehixNube = {
    html() {
      const s = st.sesion;
      if (!st.listo) return '<p class="sm mut">Conectando con la nube…</p>';
      const msg = `<div class="msg">${esc(st.msg)}</div>`;
      if (!s && !st.esperandoCodigo) return `<div class="card"><b>Tu cuenta VehiX Pro</b><p class="sm mut">Te enviamos un código a tu correo para conectar la nube y tu suscripción. No necesitas otra contraseña.</p>
        <label>Correo<input id="nbCorreo" type="email" autocomplete="email" value="${esc(st.correo || app()?.correo() || '')}"></label><div class="acts"><button class="pri" data-act="nube:enviar">Enviarme el código</button></div>${msg}</div>`;
      if (!s) return `<div class="card"><b>Revisa tu correo</b><p class="sm mut">Escribe el código de 6 dígitos que enviamos a ${esc(st.correo)}.</p>
        <label>Código<input id="nbCod" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label><div class="acts"><button class="pri" data-act="nube:verificar">Confirmar</button><button class="ghost" data-act="nube:otro">Cambiar correo</button></div>${msg}</div>`;
      return `<div class="card"><b>Conectado como ${esc(s.user.email)}</b><p class="sm mut">${app()?.proInfo()?.tipo === 'pro' ? 'Copia en la nube activa' + (st.ultima ? ' · última: ' + st.ultima.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '') + '. Las fotos de facturas se quedan en el teléfono.' : 'La copia en la nube se activa cuando tu suscripción esté pagada.'}</p>
        <div class="acts"><button data-act="nube:recuperar">Recuperar mis datos de la nube</button><button class="ghost" data-act="nube:salir">Desconectar</button></div>${msg}</div>`;
    },
    async accion(k) {
      try {
        if (k === 'enviar') {
          const c = (document.querySelector('#nbCorreo')?.value || '').trim();
          if (!/^\S+@\S+\.\S+$/.test(c)) return aviso('Escribe un correo válido.');
          st.correo = c; aviso('Enviando…');
          const { error } = await sb.auth.signInWithOtp({ email: c, options: { shouldCreateUser: true } });
          if (error) return aviso('No se pudo enviar: ' + error.message);
          st.esperandoCodigo = true; return aviso('Código enviado. Puede tardar un minuto; revisa también Spam.');
        }
        if (k === 'verificar') {
          const t = (document.querySelector('#nbCod')?.value || '').trim();
          const { data, error } = await sb.auth.verifyOtp({ email: st.correo, token: t, type: 'email' });
          if (error) return aviso('Código incorrecto o vencido.');
          st.sesion = data.session; st.esperandoCodigo = false; st.msg = '';
          await revisarPro(); return pintar();
        }
        if (k === 'otro') { st.esperandoCodigo = false; st.msg = ''; return pintar(); }
        if (k === 'salir') { await sb.auth.signOut(); st.sesion = null; st.msg = ''; return pintar(); }
        if (k === 'recuperar') {
          const { data, error } = await sb.from('respaldos').select('datos,updated_at').eq('user_id', st.sesion.user.id).maybeSingle();
          if (error || !data) return aviso('Todavía no hay una copia en la nube.');
          if (!confirm('¿Reemplazar los datos de este teléfono por la copia del ' + new Date(data.updated_at).toLocaleString('es-CO') + '?')) return;
          app().restaurar(data.datos); return aviso('Datos recuperados de la nube.');
        }
      } catch (e) { aviso('Sin conexión. Intenta de nuevo.'); }
    }
  };

  window.vehixIniciarPago = async function (plan) {
    if (!st.sesion) return aviso('Primero conecta tu correo aquí abajo; así tu suscripción queda a tu nombre.');
    aviso('Abriendo Mercado Pago…');
    const { data, error } = await sb.functions.invoke('crear-suscripcion', { body: { plan, volver: location.origin + location.pathname + '#pro' } });
    if (error || !data?.init_point) return aviso('No se pudo iniciar el pago. Intenta de nuevo en un momento.');
    location.href = data.init_point;
  };

  window.addEventListener('vehix:guardado', () => { clearTimeout(tSubir); tSubir = setTimeout(subir, 4000); });
  window.addEventListener('focus', revisarPro);

  cargar('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js').then(async () => {
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vehix-nube' } });
    const { data } = await sb.auth.getSession(); st.sesion = data.session; st.listo = true;
    sb.auth.onAuthStateChange((_e, s) => { st.sesion = s; });
    await revisarPro(); pintar();
  }).catch(() => { st.listo = true; st.msg = 'Sin internet: la nube se conecta cuando vuelvas a tener señal.'; pintar(); });
})();
