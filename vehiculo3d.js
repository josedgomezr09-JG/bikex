/* VehiX 3D — modelos de vehículos hechos con código (sin archivos externos) y piezas pintadas según su estado.
   Uso: Vehix3D.montar(contenedor, {tipo, zonas:{clave:{st:'ok'|'warn'|'bad', cambiada:bool, nombre}}, alTocar(clave)})
        Vehix3D.actualizar(zonas) · Vehix3D.disponible() */
(function () {
  'use strict';
  const COLOR = { ok: 0x22c55e, warn: 0xf5b301, bad: 0xff3b3b, nada: 0x3a4459 };
  let T = null, R = null;      // THREE y el estado del visor
  const PI = Math.PI;

  function soportaWebGL() {
    try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; }
  }
  let cargando = null;
  function cargarThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    return cargando || (cargando = new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'lib/three.min.js'; s.async = true;
      s.onload = () => window.THREE ? ok(window.THREE) : no(new Error('three')); s.onerror = () => no(new Error('three'));
      document.head.appendChild(s);
    }).catch(e => { cargando = null; throw e; }));
  }

  // ---------- utilidades de geometría ----------
  const lin = hex => new T.Color(hex).convertSRGBToLinear();
  function mat(color, o) {
    o = Object.assign({ metalness: .55, roughness: .38 }, o || {});
    const m = new T.MeshStandardMaterial(Object.assign({}, o, { color: lin(color), emissive: lin(o.emissive || 0) }));
    return m;
  }
  function malla(geo, m, x, y, z) { const me = new T.Mesh(geo, m); me.position.set(x || 0, y || 0, z || 0); me.castShadow = false; return me; }
  function tubo(a, b, r, m) {   // cilindro entre dos puntos
    const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), L = d.length();
    const me = new T.Mesh(new T.CylinderGeometry(r, r, L, 12), m);
    me.position.copy(A).add(B).multiplyScalar(.5);
    me.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return me;
  }
  function caja(w, h, d, m, x, y, z, rad) {
    if (!rad) return malla(new T.BoxGeometry(w, h, d), m, x, y, z);
    // caja con bordes redondeados (perfil extruido)
    const s = new T.Shape(), r = Math.min(rad, w / 2, h / 2);
    s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
    s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    const g = new T.ExtrudeGeometry(s, { depth: d - 2 * Math.min(r, d / 3), bevelEnabled: true, bevelThickness: Math.min(r, d / 3), bevelSize: Math.min(r, d / 3) * .9, bevelSegments: 3 });
    g.center(); return malla(g, m, x, y, z);
  }
  function perfil(puntos, ancho, m, bisel) {   // silueta lateral (x,y) extruida a lo ancho (z)
    const s = new T.Shape(); puntos.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y));
    const g = new T.ExtrudeGeometry(s, { depth: ancho, bevelEnabled: true, bevelThickness: bisel || .06, bevelSize: bisel || .06, bevelSegments: 4, curveSegments: 16 });
    g.translate(0, 0, -ancho / 2); return new T.Mesh(g, m);
  }
  function rueda(radio, ancho, zonaLlanta, zonaRin, mats, opc) {
    const g = new T.Group();
    const llanta = new T.Mesh(new T.TorusGeometry(radio - ancho * .45, ancho * .55, 18, 48), mats.zona(zonaLlanta, 0x15181f, { roughness: .9, metalness: .05 }));
    g.add(llanta);
    const rin = new T.Mesh(new T.TorusGeometry(radio - ancho * 1.05, ancho * .14, 10, 40), mats.zona(zonaRin, 0xc9d2de, { metalness: .9, roughness: .2 }));
    g.add(rin);
    const nr = (opc && opc.rayos) || 6, rr = radio - ancho * 1.05;
    for (let i = 0; i < nr; i++) {
      const a = i / nr * 2 * PI, ray = new T.Mesh(new T.BoxGeometry(rr * 2 * .98, ancho * .14, ancho * .1), mats.zona(zonaRin, 0xaeb8c6, { metalness: .9, roughness: .25 }));
      ray.rotation.z = a; if (i >= nr / 2) break; g.add(ray);
    }
    const buje = new T.Mesh(new T.CylinderGeometry(ancho * .32, ancho * .32, ancho * 1.2, 16), mats.zona(zonaRin, 0x9aa5b5, { metalness: .9 }));
    buje.rotation.x = PI / 2; g.add(buje);
    return g;
  }

  // Materiales por zona: los de una misma zona se pintan juntos según su estado
  function fabricaMats() {
    const porZona = {};
    return {
      porZona,
      zona(clave, base, o) {
        const m = mat(base, o); m.userData = { zona: clave, base: lin(base) };
        if (clave) (porZona[clave] = porZona[clave] || []).push(m);
        return m;
      },
      fijo(base, o) { return mat(base, o); }
    };
  }

  // ---------- modelos ----------
  // Todos miran hacia +X (frente), el piso es y=0 y el ancho va en Z.
  function moto(M, colorCuerpo) {
    const g = new T.Group(), cuerpo = M.zona('carroceria', colorCuerpo, { metalness: .35, roughness: .3 });
    const metal = M.fijo(0x8c97a8, { metalness: .9, roughness: .25 }), negro = M.fijo(0x1a1d24, { roughness: .7, metalness: .2 });
    const rD = rueda(.62, .16, 'llantaDel', 'rodDel', M, { rayos: 10 }); rD.position.set(1.32, .62, 0); g.add(rD);
    const rT = rueda(.64, .2, 'llantaTras', 'rodTras', M, { rayos: 10 }); rT.position.set(-1.32, .64, 0); g.add(rT);
    // frenos (discos)
    const dD = malla(new T.CylinderGeometry(.27, .27, .02, 32), M.zona('frenoDel', 0xb9c3cf, { metalness: .95, roughness: .3 }), 1.32, .62, .13); dD.rotation.x = PI / 2; g.add(dD);
    g.add(caja(.12, .1, .06, M.zona('frenoDel', 0xd12b2b), 1.12, .78, .15));
    const dT = malla(new T.CylinderGeometry(.2, .2, .02, 32), M.zona('frenoTras', 0xb9c3cf, { metalness: .95, roughness: .3 }), -1.32, .64, -.15); dT.rotation.x = PI / 2; g.add(dT);
    g.add(caja(.1, .09, .05, M.zona('frenoTras', 0xd12b2b), -1.18, .5, -.17));
    // suspensión delantera (barras) y dirección
    const sus = M.zona('suspension', 0xd9dee6, { metalness: .95, roughness: .15 });
    [.11, -.11].forEach(z => { g.add(tubo([1.32, .62, z], [1.02, 1.5, z], .045, sus)); });
    g.add(tubo([1.0, 1.42, 0], [.96, 1.66, 0], .07, M.zona('direccion', 0x606a7a, { metalness: .8 })));
    // manubrio, manijas (clutch a la izquierda)
    g.add(tubo([.92, 1.74, -.42], [.92, 1.74, .42], .025, metal));
    g.add(caja(.16, .03, .03, M.zona('clutch', 0x9aa5b5, { metalness: .9 }), .99, 1.72, -.34));
    g.add(caja(.16, .03, .03, M.zona('frenoDel', 0x9aa5b5, { metalness: .9 }), .99, 1.72, .34));
    [-.43, .43].forEach(z => { const p = malla(new T.CylinderGeometry(.035, .035, .12, 12), negro, .92, 1.74, z); p.rotation.x = PI / 2; g.add(p); });
    // farola y stop
    const luz = M.zona('luces', 0xe8f1ff, { emissive: 0x99c2ff, emissiveIntensity: .45, metalness: .2, roughness: .1 });
    const far = malla(new T.SphereGeometry(.15, 24, 16), luz, 1.13, 1.5, 0); far.scale.set(.55, 1, 1); g.add(far);
    g.add(caja(.08, .07, .16, M.zona('luces', 0xff4040, { emissive: 0xff2020, emissiveIntensity: .5 }), -1.33, 1.2, 0, .02));
    // tanque y sillín
    const tq = malla(new T.SphereGeometry(.5, 32, 20), cuerpo, .42, 1.42, 0); tq.scale.set(1.15, .52, .62); g.add(tq);
    g.add(caja(1.05, .13, .3, negro, -.42, 1.31, 0, .05));
    g.add(perfil([[-.05, 1.25], [-1.4, 1.22], [-1.45, 1.1], [-.1, 1.05]], .22, cuerpo, .04));   // colín
    // chasis
    const ch = M.fijo(0x2b313d, { metalness: .7, roughness: .35 });
    g.add(tubo([.98, 1.55, 0], [.05, 1.3, 0], .045, ch)); g.add(tubo([.95, 1.45, 0], [.4, .52, 0], .045, ch));
    g.add(tubo([.05, 1.3, 0], [-.12, .78, 0], .045, ch)); g.add(tubo([.4, .52, 0], [-.12, .62, 0], .045, ch));
    // basculante y amortiguador trasero
    [.13, -.13].forEach(z => g.add(tubo([-.12, .72, z], [-1.32, .64, z], .035, ch)));
    g.add(tubo([-.78, .76, 0], [-.35, 1.18, 0], .05, M.zona('suspension', 0xf0c419, { metalness: .6 })));
    // motor (bloque, culata, tapas)
    const mot = M.zona('motor', 0x6b7586, { metalness: .85, roughness: .35 });
    g.add(caja(.68, .5, .42, mot, .2, .78, 0, .06));
    const cul = caja(.34, .26, .36, mot, .42, 1.1, 0, .05); cul.rotation.z = -.35; g.add(cul);
    for (let i = 0; i < 4; i++) g.add(caja(.38, .02, .38, mot, .43 - i * .02, 1.0 + i * .06, 0));
    const tapa = malla(new T.CylinderGeometry(.18, .18, .05, 28), mot, .12, .74, .23); tapa.rotation.x = PI / 2; g.add(tapa);
    // filtro de aire y batería (debajo del sillín)
    g.add(caja(.32, .22, .3, M.zona('filtroAire', 0x2f3644, { metalness: .4, roughness: .6 }), -.25, 1.06, 0, .05));
    g.add(caja(.2, .2, .26, M.zona('bateria', 0x1e2430, { metalness: .3, roughness: .5 }), -.58, 1.02, 0, .03));
    // transmisión: piñón, corona y cadena
    const tra = M.zona('cadena', 0xc6cfdb, { metalness: .95, roughness: .3 });
    const pin = malla(new T.CylinderGeometry(.09, .09, .03, 18), tra, .03, .72, -.2); pin.rotation.x = PI / 2; g.add(pin);
    const cor = malla(new T.CylinderGeometry(.24, .24, .03, 32), tra, -1.32, .64, -.2); cor.rotation.x = PI / 2; g.add(cor);
    const curva = new T.CatmullRomCurve3([
      new T.Vector3(.03, .81, -.2), new T.Vector3(-.65, .9, -.2), new T.Vector3(-1.32, .88, -.2), new T.Vector3(-1.56, .64, -.2),
      new T.Vector3(-1.32, .4, -.2), new T.Vector3(-.65, .55, -.2), new T.Vector3(.03, .63, -.2), new T.Vector3(.12, .72, -.2)], true);
    g.add(new T.Mesh(new T.TubeGeometry(curva, 90, .022, 6, true), tra));
    // escape
    const esc = M.fijo(0xb8c0cc, { metalness: 1, roughness: .18 });
    g.add(tubo([.42, .9, .18], [.1, .45, .22], .04, esc)); g.add(tubo([.1, .45, .22], [-.55, .55, .24], .045, esc));
    g.add(tubo([-.55, .58, .24], [-1.1, .8, .24], .085, esc));
    // guardabarros
    const gb = new T.Mesh(new T.TorusGeometry(.7, .05, 8, 24, PI * .55), cuerpo); gb.position.set(1.32, .62, 0); gb.rotation.z = PI * .2; g.add(gb);
    return g;
  }

  function scooter(M, colorCuerpo) {
    const g = new T.Group(), cuerpo = M.zona('carroceria', colorCuerpo, { metalness: .3, roughness: .28 });
    const negro = M.fijo(0x1a1d24, { roughness: .7 });
    const rD = rueda(.42, .14, 'llantaDel', 'rodDel', M, { rayos: 6 }); rD.position.set(1.05, .42, 0); g.add(rD);
    const rT = rueda(.42, .16, 'llantaTras', 'rodTras', M, { rayos: 6 }); rT.position.set(-.95, .42, 0); g.add(rT);
    const dD = malla(new T.CylinderGeometry(.2, .2, .02, 28), M.zona('frenoDel', 0xb9c3cf, { metalness: .95 }), 1.05, .42, .1); dD.rotation.x = PI / 2; g.add(dD);
    const dT = malla(new T.CylinderGeometry(.17, .17, .05, 28), M.zona('frenoTras', 0x9aa5b5, { metalness: .9 }), -.95, .42, -.12); dT.rotation.x = PI / 2; g.add(dT);
    // escudo frontal, piso y carenado trasero
    g.add(perfil([[1.0, .55], [1.18, 1.0], [1.05, 1.55], [.85, 1.6], [.78, 1.0], [.6, .6], [.55, .48]], .5, cuerpo, .08));
    g.add(caja(.9, .1, .5, cuerpo, .1, .5, 0, .04));
    g.add(perfil([[-.35, .55], [-.3, 1.05], [-1.2, 1.12], [-1.38, .9], [-1.2, .6], [-.6, .5]], .55, cuerpo, .1));
    g.add(caja(.95, .14, .34, negro, -.75, 1.2, 0, .06));
    const sus = M.zona('suspension', 0xd9dee6, { metalness: .9 });
    [.08, -.08].forEach(z => g.add(tubo([1.05, .42, z], [.95, 1.0, z], .035, sus)));
    g.add(tubo([.93, 1.58, 0], [.9, 1.8, 0], .05, M.zona('direccion', 0x606a7a)));
    g.add(tubo([.9, 1.82, -.38], [.9, 1.82, .38], .03, M.fijo(0x9aa5b5, { metalness: .9 })));
    g.add(caja(.14, .03, .03, M.zona('frenoTras', 0x9aa5b5), .97, 1.8, -.3)); g.add(caja(.14, .03, .03, M.zona('frenoDel', 0x9aa5b5), .97, 1.8, .3));
    g.add(caja(.12, .12, .3, M.zona('luces', 0xe8f1ff, { emissive: 0x99c2ff, emissiveIntensity: .45 }), 1.12, 1.35, 0, .05));
    g.add(caja(.06, .06, .3, M.zona('luces', 0xff4040, { emissive: 0xff2020, emissiveIntensity: .5 }), -1.36, .98, 0, .02));
    // motor con transmisión CVT (correa) al lado izquierdo
    g.add(caja(.75, .26, .2, M.zona('cadena', 0x7c8796, { metalness: .8 }), -.75, .45, -.2, .08));
    g.add(caja(.4, .34, .32, M.zona('motor', 0x6b7586, { metalness: .85 }), -.45, .55, .05, .06));
    g.add(caja(.26, .18, .2, M.zona('filtroAire', 0x2f3644), -.6, .75, .22, .04));
    g.add(caja(.2, .16, .22, M.zona('bateria', 0x1e2430), .15, .62, 0, .03));
    g.add(tubo([-.55, .5, .22], [-1.25, .62, .24], .06, M.fijo(0xb8c0cc, { metalness: 1, roughness: .2 })));
    return g;
  }

  // carros: sedán, camioneta (SUV/pickup) y camión
  function cuatroRuedas(M, colorCuerpo, forma) {
    const g = new T.Group(), cuerpo = M.zona('carroceria', colorCuerpo, { metalness: .5, roughness: .25 });
    const vidrio = M.zona('cabina', 0x7fb6ff, { metalness: .1, roughness: .05, transparent: true, opacity: .55 });
    const negro = M.fijo(0x15181f, { roughness: .6 });
    const F = {
      carro: { L: 4.2, W: 1.75, r: .36, ejes: [1.35, -1.3], piso: .32, techo: 1.42 },
      camioneta: { L: 4.7, W: 1.9, r: .44, ejes: [1.55, -1.5], piso: .45, techo: 1.85 },
      camion: { L: 6.0, W: 2.2, r: .52, ejes: [2.1, -1.55, -2.4], piso: .62, techo: 2.75 }
    }[forma];
    const hl = F.L / 2;
    const Wb = F.W * .9, cap = M.zona('motor', colorCuerpo, { metalness: .5, roughness: .25 });
    if (forma === 'carro') {
      g.add(perfil([[hl, F.piso + .1], [hl, .74], [hl - .12, .84], [.95, .93], [-1.6, .97], [-hl, .9], [-hl, F.piso + .1]], Wb, cuerpo, .1));
      g.add(perfil([[hl - .1, .8], [hl - .14, .86], [.97, .95], [.97, .9]], Wb + .03, cap, .02));
      g.add(perfil([[.95, .95], [.42, 1.36], [-.9, 1.38], [-1.58, .99]], Wb * .9, vidrio, .03));
      g.add(perfil([[.47, 1.33], [-.88, 1.35], [-.92, 1.42], [.4, 1.4]], Wb * .92, cuerpo, .03));
      [[.95, .95, .44, 1.36], [-.25, .97, -.24, 1.37], [-1.58, .99, -.9, 1.38]].forEach(([x1, y1, x2, y2]) => [1, -1].forEach(s => g.add(tubo([x1, y1, s * Wb * .45], [x2, y2, s * Wb * .45], .035, cuerpo))));
    } else if (forma === 'camioneta') {
      g.add(perfil([[hl, F.piso + .1], [hl, 1.02], [hl - .18, 1.13], [1.05, 1.2], [-hl, 1.24], [-hl, F.piso + .1]], Wb, cuerpo, .12));
      g.add(perfil([[hl - .12, 1.08], [hl - .18, 1.14], [1.07, 1.22], [1.07, 1.16]], Wb + .03, cap, .02));
      g.add(perfil([[1.05, 1.21], [.6, 1.76], [-hl + .2, 1.8], [-hl + .1, 1.24]], Wb * .92, vidrio, .03));
      g.add(perfil([[.64, 1.74], [-hl + .2, 1.78], [-hl + .15, 1.86], [.58, 1.82]], Wb * .94, cuerpo, .03));
      [[1.05, 1.21, .62, 1.76], [-.3, 1.23, -.3, 1.77], [-hl + .1, 1.24, -hl + .2, 1.8]].forEach(([x1, y1, x2, y2]) => [1, -1].forEach(s => g.add(tubo([x1, y1, s * Wb * .46], [x2, y2, s * Wb * .46], .045, cuerpo))));
      [1, -1].forEach(s => g.add(tubo([.5, 1.9, s * Wb * .38], [-hl + .3, 1.9, s * Wb * .38], .025, M.fijo(0x2a2f38))));   // barras de techo
    } else {
      g.add(perfil([[hl, F.piso + .1], [hl, 1.5], [hl - 1.6, 1.5], [hl - 1.6, F.piso + .1]], F.W, cap, .1));
      g.add(perfil([[hl, 1.5], [hl - .2, 2.5], [hl - 1.0, 2.55], [hl - 1.0, 1.5]], F.W * .94, vidrio, .03));
      g.add(perfil([[hl - 1.0, 1.5], [hl - 1.0, 2.62], [hl - 1.6, 2.62], [hl - 1.6, 1.5]], F.W, cap, .06));
      g.add(caja(1.0, .08, F.W, cap, hl - .6, 2.6, 0, .03));
      g.add(caja(4.1, 2.2, F.W * 1.02, M.zona('carroceria', 0xe6e9ef, { metalness: .2, roughness: .5 }), -1.0, 1.85, 0, .06));
      g.add(caja(5.6, .18, .5, negro, -.25, .62, 0));
    }
    // ruedas, frenos y suspensión
    const ejes = F.ejes, lados = [F.W / 2 - .02, -(F.W / 2 - .02)];
    ejes.forEach((x, i) => lados.forEach(z => {
      const zl = i === 0 ? 'llantaDel' : 'llantaTras', zr = i === 0 ? 'rodDel' : 'rodTras';
      const w = rueda(F.r, F.r * .55, zl, zr, M, { rayos: 5 }); w.position.set(x, F.r, z); g.add(w);
      const d = malla(new T.CylinderGeometry(F.r * .5, F.r * .5, .03, 28), M.zona(i === 0 ? 'frenoDel' : 'frenoTras', 0xb9c3cf, { metalness: .95 }), x, F.r, z + (z > 0 ? -.06 : .06)); d.rotation.x = PI / 2; g.add(d);
      g.add(tubo([x, F.r, z * .7], [x - .05, F.r + .45, z * .55], .05, M.zona('suspension', 0xf0c419, { metalness: .6 })));
    }));
    // luces
    const luz = M.zona('luces', 0xe8f1ff, { emissive: 0x99c2ff, emissiveIntensity: .55 }), stop = M.zona('luces', 0xff4040, { emissive: 0xff2020, emissiveIntensity: .55 });
    const yl = forma === 'camion' ? 1.0 : forma === 'camioneta' ? .9 : .66;
    [F.W / 2 - .28, -(F.W / 2 - .28)].forEach(z => { g.add(caja(.08, .14, .34, luz, hl + .04, yl, z, .03)); g.add(caja(.08, .14, .26, stop, (forma === 'camion' ? -3.05 : -hl - .04), yl + (forma === 'camion' ? -.2 : .1), z, .03)); });
    // parrilla, transmisión por debajo y batería/filtro visibles en el motor
    g.add(caja(.04, .22, F.W * .45, negro, hl + .05, yl - .02, 0));
    g.add(caja(F.L * .5, .12, .3, M.zona('cadena', 0x6b7586, { metalness: .8 }), .1, F.piso, 0));
    return g;
  }

  // ---------- visor ----------
  function crear(cont, cfg) {
    const ancho = cont.clientWidth || 320, alto = cont.clientHeight || 280;
    const ren = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); ren.setSize(ancho, alto);
    ren.outputEncoding = T.sRGBEncoding; ren.toneMapping = T.ACESFilmicToneMapping; ren.toneMappingExposure = 1.15;
    const esc = new T.Scene();
    const cam = new T.PerspectiveCamera(32, ancho / alto, .1, 100);
    esc.add(new T.HemisphereLight(0xcfe3ff, 0x0b0f17, .9));
    const sol = new T.DirectionalLight(0xffffff, 1.25); sol.position.set(4, 6, 5); esc.add(sol);
    const borde = new T.DirectionalLight(0x3d8bff, 1.1); borde.position.set(-5, 3, -4); esc.add(borde);
    const frente = new T.PointLight(0x7fd1ff, .5, 20); frente.position.set(3, 2, 3); esc.add(frente);
    // piso con sombra suave
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const gr = x.createRadialGradient(128, 128, 10, 128, 128, 128); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    const piso = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }));
    piso.rotation.x = -PI / 2; esc.add(piso);
    const anillo = new T.Mesh(new T.RingGeometry(1, 1.02, 96), new T.MeshBasicMaterial({ color: 0x1769ff, transparent: true, opacity: .35 }));
    anillo.rotation.x = -PI / 2; anillo.position.y = .005; esc.add(anillo);

    const st = { ren, esc, cam, piso, anillo, cont, cfg, grupo: null, M: null, rotY: -.55, rotX: .12, velY: 0, arrastre: null, ultimoToque: 0, visible: true, activo: null, t0: performance.now(), raf: 0, etiquetas: [] };
    ren.domElement.className = 'v3dCanvas'; ren.domElement.setAttribute('role', 'img'); ren.domElement.setAttribute('aria-label', 'Vista 3D de tu vehículo: gírala con el dedo y toca una pieza');
    cont.appendChild(ren.domElement);
    construir(st, cfg.tipo, cfg.color);
    eventos(st);
    st.io = new IntersectionObserver(e => { st.visible = e[0].isIntersecting; if (st.visible) bucle(st); }, { threshold: .05 });
    st.io.observe(ren.domElement);
    bucle(st);
    return st;
  }

  function construir(st, tipo, color) {
    if (st.grupo) { st.esc.remove(st.grupo); st.grupo.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const M = fabricaMats(), colorC = color || 0x1769ff;
    const familia = { moto, scooter }[tipo];
    const grupo = familia ? familia(M, colorC) : cuatroRuedas(M, colorC, ['camioneta', 'camion'].includes(tipo) ? tipo : 'carro');
    // centrar y escalar para que quepa
    const caja3 = new T.Box3().setFromObject(grupo), tam = caja3.getSize(new T.Vector3()), cen = caja3.getCenter(new T.Vector3());
    grupo.children.forEach(o => { o.position.x -= cen.x; o.position.z -= cen.z; });
    const s = 3.1 / Math.max(tam.x, tam.z * 1.6, tam.y * 1.3);
    const piv = new T.Group(); piv.add(grupo); piv.scale.setScalar(s);
    st.esc.add(piv); st.grupo = piv; st.M = M; st.tipo = tipo;
    st.piso.scale.set(tam.x * s * 1.25, tam.x * s * .8, 1); st.anillo.scale.setScalar(tam.x * s * .62);
    const h = tam.y * s;
    st.cam.position.set(0, h * .62 + .9, 4.6 + h * .35); st.cam.lookAt(0, h * .42, 0); st.mira = h * .42;
    pintar(st);
  }

  function pintar(st) {
    const zonas = st.cfg.zonas || {};
    Object.entries(st.M.porZona).forEach(([clave, mats]) => {
      const z = zonas[clave];
      mats.forEach(m => {
        m.userData.st = z ? z.st : null; m.userData.cambiada = !!(z && z.cambiada);
        if (!m.userData.emi0) m.userData.emi0 = { c: m.emissive.clone(), i: m.emissiveIntensity };
        if (z && (z.st === 'bad' || z.st === 'warn') && clave !== 'carroceria') {
          m.color.copy(m.userData.base).lerp(lin(COLOR[z.st]), .6);
          m.emissive.copy(lin(COLOR[z.st])); m.emissiveIntensity = .25;
        } else { m.color.copy(m.userData.base); m.emissive.copy(m.userData.emi0.c); m.emissiveIntensity = m.userData.emi0.i; }
      });
    });
  }

  function eventos(st) {
    const el = st.ren.domElement, ray = new T.Raycaster(), p = new T.Vector2();
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', e => { st.arrastre = { x: e.clientX, y: e.clientY, rx: st.rotY, mov: 0, t: performance.now() }; st.ultimoToque = performance.now(); el.setPointerCapture && el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => {
      if (!st.arrastre) return; const dx = e.clientX - st.arrastre.x; st.arrastre.mov = Math.max(st.arrastre.mov, Math.abs(dx));
      const nv = st.arrastre.rx + dx * .012; st.velY = nv - st.rotY; st.rotY = nv; st.ultimoToque = performance.now(); bucle(st);
    });
    const fin = e => {
      const a = st.arrastre; st.arrastre = null; if (!a) return;
      if (a.mov < 6 && performance.now() - a.t < 450) {   // fue un toque: ¿qué pieza?
        const r = el.getBoundingClientRect(); p.x = ((e.clientX - r.left) / r.width) * 2 - 1; p.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        ray.setFromCamera(p, st.cam);
        const hit = ray.intersectObject(st.grupo, true).find(h => h.object.material && h.object.material.userData && h.object.material.userData.zona && h.object.material.userData.zona !== 'carroceria' && (st.cfg.zonas || {})[h.object.material.userData.zona]);
        if (hit) { st.activo = hit.object.material.userData.zona; st.tActivo = performance.now(); st.cfg.alTocar && st.cfg.alTocar(st.activo); bucle(st); }
      }
    };
    el.addEventListener('pointerup', fin); el.addEventListener('pointercancel', () => { st.arrastre = null; });
    st.alRedim = () => { const w = st.cont.clientWidth, h = st.cont.clientHeight; if (!w || !h) return; st.ren.setSize(w, h); st.cam.aspect = w / h; st.cam.updateProjectionMatrix(); bucle(st); };
    window.addEventListener('resize', st.alRedim);
  }

  const reducido = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function bucle(st) {
    if (st.raf || !st.visible || document.hidden || !st.ren.domElement.isConnected) return;
    st.raf = requestAnimationFrame(() => {
      st.raf = 0;
      const t = (performance.now() - st.t0) / 1000, quieto = performance.now() - st.ultimoToque > 2500;
      if (!st.arrastre) { st.velY *= .92; st.rotY += st.velY; if (quieto && !reducido()) st.rotY += .0035; }
      st.grupo.rotation.y = st.rotY; st.grupo.rotation.x = 0;
      // palpitar las piezas vencidas o próximas, brillo en la pieza tocada y en las recién cambiadas
      Object.entries(st.M.porZona).forEach(([clave, mats]) => mats.forEach(m => {
        const s = m.userData.st, act = st.activo === clave;
        if (s === 'bad') m.emissiveIntensity = .25 + .45 * (.5 + .5 * Math.sin(t * 5));
        else if (s === 'warn') m.emissiveIntensity = .18 + .25 * (.5 + .5 * Math.sin(t * 3));
        else if (m.userData.cambiada) { m.emissive.copy(lin(0x22c55e)); m.emissiveIntensity = .15 + .2 * (.5 + .5 * Math.sin(t * 2)); }
        if (act) m.emissiveIntensity = Math.max(m.emissiveIntensity, .7 + .3 * Math.sin(t * 8));
      }));
      st.anillo.material.opacity = .25 + .15 * Math.sin(t * 1.5);
      st.ren.render(st.esc, st.cam);
      etiquetas(st);
      const animar = !reducido() || st.arrastre || Math.abs(st.velY) > .0005 || Object.values(st.cfg.zonas || {}).some(z => z.st === 'bad' || z.st === 'warn');
      if (animar) bucle(st);
    });
  }

  // etiquetas flotantes sobre las piezas con alerta
  function etiquetas(st) {
    const capa = st.capa || (st.capa = (() => { const d = document.createElement('div'); d.className = 'v3dEtiquetas'; d.setAttribute('aria-hidden', 'true'); st.cont.appendChild(d); return d; })());
    if (!capa.isConnected) st.cont.appendChild(capa);
    const zonas = st.cfg.zonas || {}, orden = { bad: 0, warn: 1, ok: 2 }, puestos = [];
    const claves = Object.keys(zonas).filter(k => zonas[k].st === 'bad' || zonas[k].st === 'warn' || zonas[k].cambiada).sort((a, b) => orden[zonas[a].st] - orden[zonas[b].st]).slice(0, 5);
    const w = st.cont.clientWidth, h = st.cont.clientHeight, v = new T.Vector3();
    capa.innerHTML = claves.map(k => {
      const mats = st.M.porZona[k]; if (!mats) return '';
      let m = null; st.grupo.traverse(o => { if (!m && o.material && o.material.userData && o.material.userData.zona === k) m = o; });
      if (!m) return '';
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); m.geometry.boundingBox.getCenter(v); m.localToWorld(v); v.project(st.cam);
      const x = (v.x * .5 + .5) * w, y = (-v.y * .5 + .5) * h; if (v.z > 1) return '';
      if (puestos.some(([px, py]) => Math.abs(px - x) < 90 && Math.abs(py - y) < 24)) return ''; puestos.push([x, y]);   // no tapar una etiqueta más importante
      const z = zonas[k], cls = z.st === 'bad' ? 'bad' : z.st === 'warn' ? 'warn' : 'ok';
      return `<span class="v3dTag ${cls}" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px">${z.st === 'bad' ? '⚠' : z.st === 'warn' ? '⏳' : '✓'} ${z.nombre}</span>`;
    }).join('');
  }

  window.Vehix3D = {
    disponible: soportaWebGL,
    async montar(cont, cfg) {
      if (!soportaWebGL()) throw new Error('sin WebGL');
      T = await cargarThree();
      if (!cont.isConnected && cont.id) cont = document.getElementById(cont.id) || cont;   // la pantalla se redibujó mientras cargaba
      if (!cont.isConnected) return R;
      if (R && R.ren) {   // reutiliza el visor: solo lo mueve al nuevo lugar y lo actualiza
        R.cont = cont; R.cfg = cfg; cont.appendChild(R.ren.domElement); if (R.capa) cont.appendChild(R.capa);
        if (R.tipo !== cfg.tipo || R.color !== cfg.color) { construir(R, cfg.tipo, cfg.color); R.color = cfg.color; } else pintar(R);
        R.io.disconnect(); R.io.observe(R.ren.domElement); R.alRedim(); R.visible = true; bucle(R); return R;
      }
      R = crear(cont, cfg); R.color = cfg.color; return R;
    },
    resaltar(clave) { if (R) { R.activo = clave; bucle(R); } },
    actualizar(zonas) { if (R) { R.cfg.zonas = zonas; pintar(R); bucle(R); } }
  };
  document.addEventListener('visibilitychange', () => { if (R && !document.hidden) bucle(R); });
})();
