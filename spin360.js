/* VehiX 360° — giro de estudio (estilo concesionario) a partir de un video del vehículo real.
   Todo ocurre en el teléfono: captura → 36 fotogramas → quitar fondo (U²-Net) → fondo blanco + sombra → WebP → visor.

   API (window.VehixSpin):
     capturar({tipo})            → Promise<{fotos:Blob[]}|{video:File}|null>   cámara con silueta guía
     elegirVideo()               → Promise<{video:File}|null>                     video de la galería
     procesarConPantalla(fuente) → Promise<{frames:Blob[], w, h, tipo, creado}>
     guardar(id, giro) / leer(id) / borrar(id)                                     IndexedDB 'vehix-360'
     visor(contenedor, frames, {invertir, autogiro}) → {destruir(), irA(i)}
*/
(function () {
  'use strict';
  const N = 36;                    // un fotograma cada 10°
  const SALIDA = { w: 960, h: 640 };
  const BASE = 0.84;               // altura del piso en la imagen final (proporción)
  const ALTO_VEH = 0.5;            // alto que ocupa el vehículo en la imagen final
  const ENTRADA_IA = 320;          // U²-Net trabaja a 320×320
  const MAX_SEG = 20;

  // ---------------------------------------------------------------- utilidades
  const esperar = ms => new Promise(r => setTimeout(r, ms));
  const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const aBlob = (c, tipo, q) => new Promise(ok => c.toBlob(ok, tipo, q));
  function cargarScript(src) {
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('No se pudo cargar la herramienta para quitar el fondo. Revisa tu conexión a internet.')); document.head.appendChild(s); });
  }
  async function imagenDe(blob) {
    if (window.createImageBitmap) { try { return await createImageBitmap(blob); } catch (e) { /* Safari viejo */ } }
    const u = URL.createObjectURL(blob), im = new Image(); im.src = u; await im.decode(); URL.revokeObjectURL(u); return im;
  }
  let webpOK = null;
  async function formato() {
    if (webpOK === null) { const b = await aBlob(lienzo(2, 2), 'image/webp', .8); webpOK = !!(b && b.type === 'image/webp'); }
    return webpOK ? 'image/webp' : 'image/jpeg';   // Safari en iPhone no siempre crea WebP: usa JPEG (el fondo es blanco, se ve igual)
  }

  // ---------------------------------------------------------------- siluetas guía (de lado)
  const SILUETA = {
    moto: 'M70 150a34 34 0 1 0 0.1 0M250 150a34 34 0 1 0 0.1 0M70 150l45-55h60l30-25h22M115 95l-10-25h40l20 25M175 95l75 55M205 70l10-22h18',
    carro: 'M48 150a24 24 0 1 0 0.1 0M232 150a24 24 0 1 0 0.1 0M24 150v-34l30-10 40-38h108l46 38 32 8v36h-32M72 150h136'
  };
  const siluetaSVG = t => `<svg viewBox="0 0 300 200" class="sp-sil" aria-hidden="true"><path d="${SILUETA[t] || SILUETA.moto}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="10 9" opacity=".85"/></svg>`;

  // ---------------------------------------------------------------- estilos (una sola vez)
  function estilos() {
    if (document.getElementById('sp-css')) return;
    const s = document.createElement('style'); s.id = 'sp-css';
    s.textContent = `
.sp-cap{position:fixed;inset:0;z-index:9999;background:#000;color:#fff;display:flex;flex-direction:column;font-family:system-ui,-apple-system,sans-serif}
.sp-cap video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.sp-cap .sp-capa{position:relative;flex:1;display:grid;place-items:center;pointer-events:none}
.sp-sil{width:min(84vw,460px);filter:drop-shadow(0 0 6px rgba(0,0,0,.7))}
.sp-top,.sp-bot{position:relative;z-index:2;padding:max(14px,env(safe-area-inset-top)) 56px 12px;background:linear-gradient(rgba(0,0,0,.75),transparent);text-align:center}
.sp-bot{padding:16px 16px max(18px,env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(0,0,0,.8));display:grid;justify-items:center;gap:10px}
.sp-top b{font-size:17px}.sp-top p{margin:6px 0 0;font-size:14px;opacity:.9}
.sp-rec{width:78px;height:78px;border-radius:50%;border:4px solid #fff;background:transparent;display:grid;place-items:center;position:relative;padding:0}
.sp-rec i{width:58px;height:58px;border-radius:50%;background:#ff3b30;transition:.2s}
.sp-rec.on i{width:28px;height:28px;border-radius:7px}
.sp-rec svg{position:absolute;inset:-8px;width:94px;height:94px;transform:rotate(-90deg)}
.sp-x{position:absolute;right:12px;top:max(10px,env(safe-area-inset-top));z-index:3;width:44px;height:44px;border-radius:50%;border:0;background:rgba(0,0,0,.5);color:#fff;font-size:22px}
.sp-btn{min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fff;padding:0 16px;font-weight:600;font-size:15px}
.sp-flecha{position:absolute;bottom:22%;left:50%;transform:translateX(-50%);font-size:13px;background:rgba(0,0,0,.55);padding:6px 12px;border-radius:999px;white-space:nowrap}
.sp-proc{position:fixed;inset:0;z-index:9999;background:rgba(5,8,14,.94);display:grid;place-items:center;padding:24px;color:#fff;font-family:system-ui,-apple-system,sans-serif}
.sp-proc .sp-caja{width:min(440px,100%);display:grid;gap:14px;text-align:center}
.sp-proc .sp-prev{background:#fff;border-radius:18px;aspect-ratio:3/2;display:grid;place-items:center;overflow:hidden}
.sp-proc .sp-prev canvas{width:100%;height:100%;object-fit:contain}
.sp-barra{height:10px;border-radius:99px;background:rgba(255,255,255,.15);overflow:hidden}.sp-barra i{display:block;height:100%;width:0;background:linear-gradient(90deg,#1769ff,#4da3ff);transition:width .25s}
.sp-vis{position:relative;background:#fff;border-radius:18px;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none;cursor:grab;aspect-ratio:3/2}
.sp-vis canvas{width:100%;height:100%;display:block}
.sp-ico{position:absolute;left:50%;top:10px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;color:#9aa0a8;font:700 13px system-ui,sans-serif;transition:opacity .6s;pointer-events:none}
.sp-ico.fuera{opacity:0}
.sp-carga{position:absolute;inset:0;display:grid;place-items:center;color:#8a8f98;font:600 14px system-ui,sans-serif}`;
    document.head.appendChild(s);
  }
  const ICONO360 = `<svg width="64" height="26" viewBox="0 0 64 26" fill="none" aria-hidden="true"><ellipse cx="32" cy="15" rx="29" ry="9" stroke="currentColor" stroke-width="3"/><path d="M42 2l8 4-8 4" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><text x="32" y="19" text-anchor="middle" font-size="11" font-weight="800" fill="currentColor" font-family="system-ui">360°</text></svg>`;

  // ---------------------------------------------------------------- 1. captura
  function elegirArchivo(conCamara) {
    return new Promise(ok => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = 'video/*'; if (conCamara) i.setAttribute('capture', 'environment');
      i.style.display = 'none'; document.body.appendChild(i);
      i.onchange = () => { const f = i.files && i.files[0]; i.remove(); ok(f || null); };
      window.addEventListener('focus', () => setTimeout(() => { if (i.isConnected && !(i.files && i.files.length)) { i.remove(); ok(null); } }, 1500), { once: true });
      i.click();
    });
  }
  async function elegirVideo(camara) { const f = await elegirArchivo(camara); return f ? { video: f } : null; }

  // Cámara propia con silueta: toma fotos mientras el usuario camina (unas 6 por segundo) y al final elige 36.
  async function capturar(opc) {
    estilos(); opc = opc || {};
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return elegirVideo(true);
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); }
    catch (e) { return elegirVideo(true); }   // sin permiso: usa la cámara del sistema
    return new Promise(resolver => {
      const d = document.createElement('div'); d.className = 'sp-cap'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Grabar vuelta 360°');
      const L = 2 * Math.PI * 43;
      d.innerHTML = `<video playsinline muted autoplay></video><button class="sp-x" aria-label="Cerrar">✕</button>
        <div class="sp-top"><b>Vuelta 360° de tu vehículo</b><p id="sp-msg">Pon el vehículo dentro de la silueta, a 2–3 pasos. Toca grabar y camina a su alrededor a paso parejo, sin acercarte ni alejarte.</p></div>
        <div class="sp-capa">${siluetaSVG(opc.tipo)}<span class="sp-flecha" id="sp-fl" hidden>➜ sigue caminando hacia tu derecha</span></div>
        <div class="sp-bot"><button class="sp-rec" aria-label="Grabar"><svg viewBox="0 0 94 94"><circle cx="47" cy="47" r="43" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="5"/><circle id="sp-ring" cx="47" cy="47" r="43" fill="none" stroke="#22c55e" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 ${L}"/></svg><i></i></button>
        <span id="sp-t" style="font-size:13px;opacity:.85">Una vuelta completa en 10–15 segundos</span>
        <button class="sp-btn" id="sp-gal">Mejor subir un video</button></div>`;
      document.body.appendChild(d);
      const v = d.querySelector('video'), rec = d.querySelector('.sp-rec'), ring = d.querySelector('#sp-ring'), msg = d.querySelector('#sp-msg'), tt = d.querySelector('#sp-t');
      v.srcObject = stream; v.play().catch(() => { });
      let grabando = false, fotos = [], t0 = 0, timer = 0, raf = 0, ocupado = 0;
      const c = lienzo(2, 2), cx = c.getContext('2d');
      const fin = r => { clearInterval(timer); cancelAnimationFrame(raf); stream.getTracks().forEach(t => t.stop()); d.remove(); resolver(r); };
      function tomar() {
        if (!v.videoWidth || ocupado > 3) return;          // si el teléfono va lento, salta fotos en vez de trabarse
        const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); cx.drawImage(v, 0, 0, c.width, c.height);
        ocupado++; aBlob(c, 'image/jpeg', .88).then(b => { ocupado--; if (b) fotos.push({ t: performance.now() - t0, b }); });
      }
      function anillo() {
        const s = (performance.now() - t0) / 1000, p = Math.min(1, s / 12);
        ring.setAttribute('stroke-dasharray', `${(L * p).toFixed(1)} ${L}`);
        tt.textContent = s < 12 ? `${s.toFixed(0)} s · da la vuelta completa` : `${s.toFixed(0)} s · toca ■ al volver al inicio`;
        d.querySelector('#sp-fl').hidden = s > 4;
        if (s >= MAX_SEG) return parar();
        raf = requestAnimationFrame(anillo);
      }
      async function parar() {
        grabando = false; rec.classList.remove('on'); rec.setAttribute('aria-label', 'Grabar'); clearInterval(timer); cancelAnimationFrame(raf);
        while (ocupado) await esperar(30);
        const s = (performance.now() - t0) / 1000;
        if (s < 5 || fotos.length < N) { msg.textContent = 'Muy corto: la vuelta debe durar al menos 6 segundos. Inténtalo otra vez.'; fotos = []; ring.setAttribute('stroke-dasharray', `0 ${L}`); return; }
        fin({ fotos: fotos.sort((a, b) => a.t - b.t).map(f => f.b) });
      }
      rec.onclick = () => {
        if (!grabando) { grabando = true; fotos = []; t0 = performance.now(); rec.classList.add('on'); rec.setAttribute('aria-label', 'Detener'); msg.textContent = 'Camina despacio alrededor del vehículo, siempre a la misma distancia.'; timer = setInterval(tomar, 160); anillo(); }
        else parar();
      };
      d.querySelector('.sp-x').onclick = () => fin(null);
      d.querySelector('#sp-gal').onclick = async () => { fin(null); resolver(await elegirVideo(false)); };
    });
  }

  // ---------------------------------------------------------------- 2. proceso
  // 2a. 36 fotogramas parejos del video o de las fotos tomadas
  async function fotogramas(fuente, avance) {
    if (fuente.fotos) {
      const F = fuente.fotos, out = [];
      for (let i = 0; i < N; i++) out.push(await imagenDe(F[Math.min(F.length - 1, Math.round(i * (F.length - 1) / N))]));
      return out;   // i/N y no i/(N-1): el último fotograma no repite el primero (la vuelta se cierra sola)
    }
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(fuente.video); v.src = url;
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('Este video no se puede leer en este teléfono. Prueba grabándolo desde VehiX.')); });
    if (!isFinite(v.duration)) {        // videos sin duración en el encabezado: se fuerza a calcularla
      v.currentTime = 1e7; await new Promise(ok => v.ondurationchange = ok); v.currentTime = 0;
    }
    const dur = v.duration;
    if (!(dur > 3)) throw new Error('El video es muy corto: graba una vuelta completa de 10 a 15 segundos.');
    const out = [], c = lienzo(2, 2), cx = c.getContext('2d');
    for (let i = 0; i < N; i++) {
      const t = Math.min(dur - 0.05, (i / N) * dur + 0.02);
      await new Promise(ok => { v.onseeked = ok; v.currentTime = t; });
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      cx.drawImage(v, 0, 0, c.width, c.height);
      out.push(await imagenDe(await aBlob(c, 'image/jpeg', .9)));
      avance && avance(i / N * .15, 'Sacando fotogramas…');
    }
    URL.revokeObjectURL(url);
    return out;
  }

  // 2b. U²-Net (u2netp, 4,5 MB) con ONNX Runtime en WebAssembly
  let sesion = null;
  async function ia() {
    if (sesion) return sesion;
    if (!window.ort) await cargarScript('lib/ort/ort.wasm.min.js');
    ort.env.wasm.wasmPaths = new URL('lib/ort/', location.href).href;
    ort.env.wasm.numThreads = 1;      // GitHub Pages no permite hilos; con 1 funciona en todos los teléfonos
    sesion = await ort.InferenceSession.create('lib/u2netp.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return sesion;
  }
  const MEDIA = [0.485, 0.456, 0.406], DESV = [0.229, 0.224, 0.225];
  async function mascara(img) {
    const S = ENTRADA_IA, c = lienzo(S, S), cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, S, S);
    const px = cx.getImageData(0, 0, S, S).data, n = S * S, x = new Float32Array(3 * n);
    let max = 1; for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = (px[i * 4 + k] / max - MEDIA[k]) / DESV[k];
    const s = await ia(), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) });
    const d = r[s.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
    const m = new Float32Array(n), k = 1 / ((hi - lo) || 1); for (let i = 0; i < n; i++) m[i] = (d[i] - lo) * k;
    return m;
  }
  // deja solo el vehículo: el objeto más grande y las piezas que lo tocan o están junto a él (las llantas a veces salen
  // como piezas sueltas porque los rayos son muy finos); quita gente u otros carros al fondo, y suaviza los bordes
  function limpiar(m, S) {
    const on = new Uint8Array(S * S); for (let i = 0; i < m.length; i++) on[i] = m[i] > .5 ? 1 : 0;
    const et = new Int32Array(S * S), comps = [null]; const pila = [];
    for (let i = 0; i < on.length; i++) {
      if (!on[i] || et[i]) continue; const id = comps.length; let tam = 0, x0 = S, y0 = S, x1 = -1, y1 = -1; pila.push(i); et[i] = id;
      while (pila.length) { const p = pila.pop(); tam++; const x = p % S, y = (p / S) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && on[p - 1] && !et[p - 1]) { et[p - 1] = id; pila.push(p - 1); } if (x < S - 1 && on[p + 1] && !et[p + 1]) { et[p + 1] = id; pila.push(p + 1); }
        if (y > 0 && on[p - S] && !et[p - S]) { et[p - S] = id; pila.push(p - S); } if (y < S - 1 && on[p + S] && !et[p + S]) { et[p + S] = id; pila.push(p + S); } }
      comps.push({ tam, x0, y0, x1, y1 });
    }
    const vale = new Uint8Array(comps.length);
    let caja = null, area = 0;
    if (comps.length > 1) {
      let mayor = 1; for (let i = 2; i < comps.length; i++) if (comps[i].tam > comps[mayor].tam) mayor = i;
      vale[mayor] = 1; caja = Object.assign({}, comps[mayor]); area = comps[mayor].tam;
      // une piezas medianas que tocan la caja del vehículo (con margen), hasta que no se agreguen más
      for (let cambio = true; cambio;) {
        cambio = false; const lado = Math.max(caja.x1 - caja.x0, caja.y1 - caja.y0), mx = lado * .35 + 3, my = lado * .2 + 3;   // una llanta suelta queda a menos de un tercio del tamaño de la moto
        for (let i = 1; i < comps.length; i++) {
          const c = comps[i]; if (vale[i] || c.tam < comps[mayor].tam * .03) continue;
          if (c.x1 < caja.x0 - mx || c.x0 > caja.x1 + mx || c.y1 < caja.y0 - my || c.y0 > caja.y1 + my) continue;
          // una pieza del vehículo (sobre todo una llanta) llega a la mitad de abajo y no sobresale por encima de él;
          // así no se pegan paredes, postes o gente que estén detrás
          const alto = caja.y1 - caja.y0;
          if (c.y1 < caja.y0 + alto * .5 || c.y0 < caja.y0 - alto * .08) continue;
          vale[i] = 1; area += c.tam; cambio = true;
          caja.x0 = Math.min(caja.x0, c.x0); caja.y0 = Math.min(caja.y0, c.y0); caja.x1 = Math.max(caja.x1, c.x1); caja.y1 = Math.max(caja.y1, c.y1);
        }
      }
    }
    const a = new Uint8ClampedArray(S * S * 4);
    for (let i = 0; i < m.length; i++) {
      let v = Math.min(1, Math.max(0, (m[i] - .3) / .4));
      if (!vale[et[i]]) { const x = i % S, y = (i / S) | 0; let cerca = false;   // borde suave junto al vehículo; lo demás fuera
        for (let dy = -6; dy <= 6 && !cerca; dy += 3) for (let dx = -6; dx <= 6; dx += 3) { const q = (y + dy) * S + (x + dx); if (q >= 0 && q < S * S && vale[et[q]]) { cerca = true; break; } }
        if (!cerca) v = 0; }
      a[i * 4 + 3] = v * 255;
    }
    return { alfa: new ImageData(a, S, S), caja: caja ? { x0: caja.x0 / S, y0: caja.y0 / S, x1: (caja.x1 + 1) / S, y1: (caja.y1 + 1) / S } : null, area: area / (S * S) };
  }
  function recorte(img, alfa) {
    const w = img.width, h = img.height, S = alfa.width;
    const mc = lienzo(S, S); mc.getContext('2d').putImageData(alfa, 0, 0);
    const c = lienzo(w, h), cx = c.getContext('2d');
    cx.drawImage(img, 0, 0, w, h);
    cx.globalCompositeOperation = 'destination-in'; cx.imageSmoothingQuality = 'high'; cx.drawImage(mc, 0, 0, w, h);
    return c;
  }
  // 2c. fondo blanco de estudio + sombra en el piso, vehículo centrado y del mismo tamaño en todos los fotogramas
  function estudio(cut, caja, esc, cxc) {
    const { w: W, h: H } = SALIDA, c = lienzo(W, H), x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    const bw = (caja.x1 - caja.x0) * cut.width, bh = (caja.y1 - caja.y0) * cut.height;
    const k = esc / bh, dw = cut.width * k, dh = cut.height * k;
    const piso = H * BASE, cxp = W / 2;
    const dx = cxp - cxc * cut.width * k, dy = piso - caja.y1 * cut.height * k;
    const sw = Math.max(bw * k * 1.2, esc * .9);   // la sombra sigue el ancho del vehículo en cada ángulo
    let g = x.createRadialGradient(cxp, piso, 0, cxp, piso, sw * .62);
    g.addColorStop(0, 'rgba(0,0,0,.22)'); g.addColorStop(.6, 'rgba(0,0,0,.08)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.save(); x.translate(cxp, piso); x.scale(1, .1); x.translate(-cxp, -piso); x.fillStyle = g; x.beginPath(); x.arc(cxp, piso, sw * .62, 0, 2 * Math.PI); x.fill(); x.restore();
    g = x.createRadialGradient(cxp, piso, 0, cxp, piso, sw * .48);
    g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.save(); x.translate(cxp, piso + 1); x.scale(1, .035); x.translate(-cxp, -piso - 1); x.fillStyle = g; x.beginPath(); x.arc(cxp, piso, sw * .48, 0, 2 * Math.PI); x.fill(); x.restore();
    x.imageSmoothingQuality = 'high'; x.drawImage(cut, dx, dy, dw, dh);
    return c;
  }
  const suavizar = (arr, r) => arr.map((_, i) => { let s = 0, n = 0; for (let j = -r; j <= r; j++) { const v = arr[(i + j + arr.length) % arr.length]; if (v != null) { s += v; n++; } } return n ? s / n : null; });

  async function procesar(fuente, avance) {
    avance = avance || (() => { });
    avance(0, 'Preparando…');
    const imgs = await fotogramas(fuente, avance);
    avance(.15, 'Cargando la IA que quita el fondo…');
    await ia();
    const cortes = [], cajas = [];
    for (let i = 0; i < N; i++) {
      const m = await mascara(imgs[i]), L = limpiar(m, ENTRADA_IA);
      cajas.push(L.caja && L.area > .01 ? L.caja : null);
      cortes.push(recorte(imgs[i], L.alfa));
      if (imgs[i].close) imgs[i].close();
      avance(.17 + .68 * (i + 1) / N, `Quitando el fondo… ${i + 1} de ${N}`, cortes[i]);
      await esperar(0);
    }
    if (cajas.filter(Boolean).length < N * .6) throw new Error('No se distinguió bien el vehículo. Grábalo con un fondo despejado, con buena luz y sin gente alrededor.');
    // tamaño y centro suavizados entre fotogramas vecinos: el vehículo no "salta" ni cambia de tamaño al girar
    const alto = suavizar(cajas.map((c, i) => c ? (c.y1 - c.y0) * cortes[i].height : null), 2);
    const centro = suavizar(cajas.map(c => c ? (c.x0 + c.x1) / 2 : null), 1);
    const ancho = cajas.map((c, i) => c ? (c.x1 - c.x0) * cortes[i].width : null);
    const relAncho = Math.max(...ancho.map((a, i) => a && alto[i] ? a / alto[i] : 0));
    const objetivo = Math.min(SALIDA.h * ALTO_VEH, SALIDA.w * .74 / Math.max(1, relAncho));   // que quepa completo también de lado
    const tipo = await formato(), frames = [];
    for (let i = 0; i < N; i++) {
      const c = cajas[i] || cajas.find(Boolean);
      const esc = objetivo * (alto[i] && cajas[i] ? (c.y1 - c.y0) * cortes[i].height / alto[i] : 1);
      const lf = estudio(cortes[i], c, esc, centro[i] != null ? centro[i] : (c.x0 + c.x1) / 2);
      frames.push(await aBlob(lf, tipo, .82));
      avance(.85 + .15 * (i + 1) / N, 'Montando el estudio…', i === 0 ? lf : null);
    }
    return { frames, w: SALIDA.w, h: SALIDA.h, tipo, creado: new Date().toISOString() };
  }

  // ---------------------------------------------------------------- guardar (IndexedDB, solo en este teléfono)
  let db = null;
  function abrirDB() {
    if (db) return Promise.resolve(db);
    return new Promise((ok, no) => { const r = indexedDB.open('vehix-360', 1); r.onupgradeneeded = () => r.result.createObjectStore('giros'); r.onsuccess = () => ok(db = r.result); r.onerror = () => no(r.error); });
  }
  async function op(modo, fn) { const d = await abrirDB(); return new Promise((ok, no) => { const t = d.transaction('giros', modo), r = fn(t.objectStore('giros')); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); }
  const guardar = (id, g) => op('readwrite', s => s.put(g, id));
  const leer = id => op('readonly', s => s.get(id));
  const borrar = id => op('readwrite', s => s.delete(id));

  // ---------------------------------------------------------------- 3. visor 360°
  function visor(cont, frames, opc) {
    estilos(); opc = opc || {};
    cont.classList.add('sp-vis'); cont.setAttribute('role', 'img'); cont.setAttribute('aria-label', 'Vista 360° de tu vehículo: desliza el dedo para girarlo');
    cont.innerHTML = `<canvas></canvas><div class="sp-ico">${ICONO360}</div><div class="sp-carga">Cargando 360°… 0%</div>`;
    const cv = cont.querySelector('canvas'), cx = cv.getContext('2d'), ico = cont.querySelector('.sp-ico'), carga = cont.querySelector('.sp-carga');
    const urls = frames.map(b => URL.createObjectURL(b)), imgs = new Array(frames.length);
    let pos = 0, vel = 0, arrastre = null, raf = 0, vivo = true, listas = 0, auto = opc.autogiro !== false, t0 = 0, ultimo = -1;
    const dir = opc.invertir ? -1 : 1, n = frames.length;
    function medir() { const r = cont.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); cv.width = Math.max(1, Math.round(r.width * k)); cv.height = Math.max(1, Math.round(r.height * k)); dibujar(true); }
    function dibujar(forzar) {
      const i = ((Math.round(pos) % n) + n) % n, im = imgs[i] || imgs.find(Boolean);
      if (!im || (!forzar && i === ultimo)) return; ultimo = i;
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      const k = Math.min(cv.width / im.width, cv.height / im.height), w = im.width * k, h = im.height * k;
      cx.drawImage(im, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
    }
    function paso(t) {
      raf = 0; if (!vivo) return;
      if (auto && listas === n) {                                  // una vuelta automática al abrir, frenando al final
        if (!t0) t0 = t; const p = Math.min(1, (t - t0) / 2600); pos = n * (1 - Math.pow(1 - p, 3)); if (p >= 1) { auto = false; pos = 0; }
      } else if (!arrastre && Math.abs(vel) > .002) { pos += vel; vel *= .94; }
      dibujar(); if (auto || (!arrastre && Math.abs(vel) > .002)) raf = requestAnimationFrame(paso);
    }
    const seguir = () => { if (!raf) raf = requestAnimationFrame(paso); };
    urls.forEach((u, i) => { const im = new Image(); im.decoding = 'async'; im.onload = () => { imgs[i] = im; listas++; carga.textContent = `Cargando 360°… ${Math.round(listas / n * 100)}%`; if (listas === n) carga.remove(); if (i === 0 || listas === n) { dibujar(true); seguir(); } }; im.src = u; });
    cont.addEventListener('pointerdown', e => { auto = false; vel = 0; arrastre = { x: e.clientX, p: pos, t: performance.now() }; ico.classList.add('fuera'); cont.setPointerCapture && cont.setPointerCapture(e.pointerId); cont.style.cursor = 'grabbing'; });
    cont.addEventListener('pointermove', e => {
      if (!arrastre) return; const ancho = cont.clientWidth || 300;
      const nuevo = arrastre.p - dir * (e.clientX - arrastre.x) / ancho * n * .9;   // deslizar todo el ancho ≈ una vuelta
      const ahora = performance.now(), dt = Math.max(1, ahora - arrastre.t); vel = (nuevo - pos) / dt * 16; arrastre.t = ahora; pos = nuevo; dibujar();
    });
    const soltar = () => { if (!arrastre) return; arrastre = null; cont.style.cursor = ''; vel = Math.max(-1.2, Math.min(1.2, vel)); seguir(); };
    cont.addEventListener('pointerup', soltar); cont.addEventListener('pointercancel', soltar);
    cont.tabIndex = 0;
    cont.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { auto = false; pos += (e.key === 'ArrowRight' ? 1 : -1); dibujar(); e.preventDefault(); } });
    const ro = window.ResizeObserver ? new ResizeObserver(medir) : null; ro && ro.observe(cont); medir();
    return { destruir() { vivo = false; ro && ro.disconnect(); urls.forEach(u => URL.revokeObjectURL(u)); }, irA(i) { auto = false; pos = i; dibujar(true); } };
  }

  // ---------------------------------------------------------------- pantalla de proceso
  async function procesarConPantalla(fuente) {
    estilos();
    const d = document.createElement('div'); d.className = 'sp-proc'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Creando la vista 360°');
    d.innerHTML = `<div class="sp-caja"><b style="font-size:18px">Creando tu vista 360°</b><div class="sp-prev"><span style="color:#8a8f98">⏳</span></div>
      <div class="sp-barra"><i></i></div><div id="sp-et" style="font-size:14px;opacity:.85">Preparando…</div>
      <p style="font-size:12px;opacity:.6;margin:0">Todo se hace en tu teléfono. Puede tardar entre 30 segundos y 2 minutos; no cierres la app.</p></div>`;
    document.body.appendChild(d);
    const barra = d.querySelector('.sp-barra i'), et = d.querySelector('#sp-et'), prev = d.querySelector('.sp-prev');
    try {
      return await procesar(fuente, (p, txt, lien) => {
        barra.style.width = (p * 100).toFixed(1) + '%'; et.textContent = txt;
        if (lien) { const im = lienzo(lien.width, lien.height); im.getContext('2d').drawImage(lien, 0, 0); im.style.background = 'repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0/20px 20px'; prev.replaceChildren(im); }
      });
    } finally { d.remove(); }
  }

  window.VehixSpin = { N, capturar, elegirVideo: () => elegirVideo(false), procesar, procesarConPantalla, guardar, leer, borrar, visor, ICONO360 };
})();
