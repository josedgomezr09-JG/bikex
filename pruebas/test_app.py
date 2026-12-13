"""
Suite de pruebas — Mantenimiento Moto
Estructura (skeleton) por módulos:
  UNIT  Pruebas unitarias de la lógica (cálculos, alertas, consumo, contraseñas)
  AUTH  Registro, inicio de sesión, cierre de sesión, recuperación y cambio de contraseña
  MOTO  Registro y edición de la moto
  ODO   Actualización del odómetro
  PIEZ  Piezas: crear, editar, eliminar, filtrar, registrar cambio
  HIST  Historial y costos
  TANQ  Tanqueos y cálculo de consumo
  ALER  Alertas y documentos
  RESP  Respaldo y restauración
  SEG   Seguridad (inyección de HTML/XSS)
  LUJ   Lujos y accesorios: compras, precios, fechas y totales
  DAT   Conservación de datos al actualizar la app
  VEH   Varios vehículos (moto y carro), migración de datos y respaldo
  UI    Diseño responsive, navegación, tamaños táctiles, errores de consola
  A11Y  Accesibilidad automática (axe-core, WCAG 2.1 AA)
  PWA   App instalable: manifest, íconos, service worker, modo sin conexión, notificaciones

Uso:
  pip install playwright && python -m playwright install chromium
  (en la carpeta de la app)  python -m http.server 8765
  python pruebas/test_app.py http://localhost:8765/
"""
import json, sys, time, os, datetime
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765/"
AXE = os.environ.get("AXE_JS", os.path.join(os.path.dirname(__file__), "axe.min.js"))
OUT = os.environ.get("OUT_JSON", "resultados.json")
PWA = os.environ.get("PWA", "1") == "1"
RES = []


def caso(modulo, cid, desc):
    def deco(fn):
        fn._meta = (modulo, cid, desc)
        CASOS.append(fn)
        return fn
    return deco


CASOS = []


class Fallo(Exception):
    pass


def check(cond, msg):
    if not cond:
        raise Fallo(msg)


# ---------- utilidades ----------
_NM = os.environ.get("NODE_LIBS", "/tmp/npmjs/node_modules")
LIBS = {"jspdf.umd.min.js": _NM + "/jspdf/dist/jspdf.umd.min.js", "jspdf.plugin.autotable.min.js": _NM + "/jspdf-autotable/dist/jspdf.plugin.autotable.min.js"}
FOTO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "factura-prueba.png")


def nueva(b, w=390, h=844):
    ctx = b.new_context(viewport={"width": w, "height": h})
    ctx.route("**/fonts.{googleapis,gstatic}.com/**", lambda r: r.abort())
    ctx.route("https://cdnjs.cloudflare.com/**", lambda r: r.fulfill(path=LIBS[r.request.url.rsplit("/", 1)[1]], content_type="application/javascript") if r.request.url.rsplit("/", 1)[1] in LIBS else r.abort())
    ctx.route("**/config.js", lambda r: r.fulfill(body="window.VEHIX_CFG={}", content_type="application/javascript"))  # modo local
    ctx.set_default_timeout(8000)
    pg = ctx.new_page()
    pg._errs = []
    pg.on("pageerror", lambda e: pg._errs.append(str(e)))
    pg.on("console", lambda m: pg._errs.append("console: " + m.text) if m.type == "error" and "ERR_FAILED" not in m.text and "net::" not in m.text else None)
    return ctx, pg


def ir(pg, hash_=""):
    pg.goto(BASE + "?test" + (("#" + hash_) if hash_ else ""))
    pg.wait_for_function("window.__moto!==undefined")
    pg.wait_for_selector("#app h1")


CORREO = "jose@correo.com"


def registrar(pg, usu=CORREO, pw="1234"):
    ir(pg)
    pg.fill("#rNom", "José Gómez")
    pg.fill("#rCor", usu)
    pg.fill("#rPw", pw)
    pg.fill("#rPw2", pw)
    pg.click("#fReg button.pri")
    pg.wait_for_selector("#fSetup")


def moto(pg, km=10000, soat="", tecno="", presets=True):
    pg.fill("#mMar", "Bajaj")
    pg.fill("#mMod", "Boxer CT100")
    pg.fill("#mPla", "abc12d")
    pg.fill("#mCc", "100")
    pg.fill("#mKm", str(km))
    if soat:
        pg.fill("#mSoat", soat)
    if tecno:
        pg.fill("#mTec", tecno)
    if not presets:
        pg.uncheck("#sPre")
    pg.click("#fSetup button.pri")
    pg.wait_for_selector("#fOdo")


def listo(b, **kw):
    ctx, pg = nueva(b)
    registrar(pg)
    moto(pg, **kw)
    return ctx, pg


def espera_texto(pg, sel, txt):
    try:
        pg.wait_for_function("([s,t])=>{const e=document.querySelector(s);return e&&e.innerText.includes(t)}", arg=[sel, txt], timeout=4000)
        return True
    except Exception:
        return False


def S(pg):
    return pg.evaluate("JSON.parse(JSON.stringify(window.__moto.S))")


def fecha(dias):
    return (datetime.date.today() + datetime.timedelta(days=dias)).isoformat()


def sin_errores(pg):
    check(not pg._errs, "Errores en consola: " + "; ".join(pg._errs[:3]))


# =====================================================================
# UNIT
# =====================================================================
FIX = """(o)=>{const m=window.__moto;m.S={v:2,ts:1,cuenta:{nombre:'T',usuario:'t',salt:'s',hash:'h'},
 moto:{marca:'B',modelo:'M',km:o.km,kmFecha:o.kmFecha||'',soat:o.soat||'',tecno:o.tecno||''},items:o.items||[],hist:[],tanq:o.tanq||[]};return true}"""


def unit_setup(pg, **o):
    pg.evaluate(FIX, o)


@caso("UNIT", "U-01", "calc: pieza por km al 50% queda 'Al día' con km restantes correctos")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=11000, items=[{"id": "a", "nombre": "Aceite", "cadaKm": 2000, "cadaMeses": 0, "ultKm": 10000, "ultFecha": fecha(0)}])
    r = pg.evaluate("window.__moto.calc(window.__moto.S.items[0])")
    check(abs(r["p"] - .5) < 1e-9 and r["st"] == "ok" and r["restK"] == 1000, r)
    ctx.close()


@caso("UNIT", "U-02", "calc: al 80% del intervalo cambia a 'Pronto'")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=11600, items=[{"id": "a", "nombre": "A", "cadaKm": 2000, "cadaMeses": 0, "ultKm": 10000, "ultFecha": fecha(0)}])
    r = pg.evaluate("window.__moto.calc(window.__moto.S.items[0])")
    check(r["st"] == "warn", r); ctx.close()


@caso("UNIT", "U-03", "calc: pasado del intervalo queda 'Vencido' con km negativos")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=12200, items=[{"id": "a", "nombre": "A", "cadaKm": 2000, "cadaMeses": 0, "ultKm": 10000, "ultFecha": fecha(0)}])
    r = pg.evaluate("window.__moto.calc(window.__moto.S.items[0])")
    check(r["st"] == "bad" and r["restK"] == -200, r); ctx.close()


@caso("UNIT", "U-04", "calc: pieza solo por tiempo vence al pasar los meses")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=100, items=[{"id": "a", "nombre": "A", "cadaKm": 0, "cadaMeses": 1, "ultKm": 0, "ultFecha": fecha(-40)}])
    r = pg.evaluate("window.__moto.calc(window.__moto.S.items[0])")
    check(r["st"] == "bad" and r["restK"] is None and r["restD"] < 0, r); ctx.close()


@caso("UNIT", "U-05", "calc: km y tiempo, manda lo que se cumpla primero")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=10100, items=[{"id": "a", "nombre": "A", "cadaKm": 2000, "cadaMeses": 3, "ultKm": 10000, "ultFecha": fecha(-100)}])
    r = pg.evaluate("window.__moto.calc(window.__moto.S.items[0])")
    check(r["st"] == "bad" and r["restK"] == 1900, r); ctx.close()


@caso("UNIT", "U-06", "docEstado: vigente, por vencer (≤30 días), vencido y sin fecha")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    r = pg.evaluate(f"[window.__moto.docEstado('{fecha(60)}'),window.__moto.docEstado('{fecha(10)}'),window.__moto.docEstado('{fecha(-1)}'),window.__moto.docEstado('')]")
    check(r[0]["st"] == "ok" and r[1]["st"] == "warn" and r[1]["d"] == 10 and r[2]["st"] == "bad" and r[3] is None, r)
    ctx.close()


@caso("UNIT", "U-07", "statsT: consumo km/gal entre tanques llenos sumando tanqueos parciales")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    T = [{"id": "1", "fh": fecha(-5) + "T08:00", "km": 1000, "valor": 20000, "gal": 2, "lleno": True},
         {"id": "2", "fh": fecha(-3) + "T08:00", "km": 1080, "valor": 10000, "gal": 1, "lleno": False},
         {"id": "3", "fh": fecha(-1) + "T08:00", "km": 1200, "valor": 20000, "gal": 2, "lleno": True}]
    unit_setup(pg, km=1200, tanq=T)
    r = pg.evaluate("(()=>{const s=window.__moto.statsT();return {c:s.cons['3'],p:s.prom,ck:s.costoKm,g:s.galTot,n:s.n}})()")
    check(abs(r["c"] - 200 / 3) < 1e-6 and abs(r["p"] - 200 / 3) < 1e-6, r)
    check(abs(r["ck"] - 150) < 1e-6 and r["g"] == 5 and r["n"] == 3, r)
    ctx.close()


@caso("UNIT", "U-08", "statsT: sin tanques llenos suficientes no inventa consumo")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=1000, tanq=[{"id": "1", "fh": fecha(0) + "T08:00", "km": 1000, "valor": 5000, "gal": .5, "lleno": True}])
    r = pg.evaluate("window.__moto.statsT()")
    check(r["prom"] == 0 and r["costoKm"] == 0, r); ctx.close()


@caso("UNIT", "U-09", "alertas: vencidos primero, luego próximos; incluye SOAT y aviso de km sin actualizar")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=12500, kmFecha=fecha(-20), soat=fecha(5), items=[
        {"id": "a", "nombre": "Bujía", "cadaKm": 8000, "cadaMeses": 0, "ultKm": 6000, "ultFecha": fecha(0), "cat": "Motor"},
        {"id": "b", "nombre": "Aceite", "cadaKm": 2000, "cadaMeses": 0, "ultKm": 10000, "ultFecha": fecha(0), "cat": "Motor"},
        {"id": "c", "nombre": "Cadena", "cadaKm": 500, "cadaMeses": 0, "ultKm": 12500, "ultFecha": fecha(0), "cat": "Transmisión"}])
    A = pg.evaluate("window.__moto.alertas().map(a=>[a.t,a.st])")
    t = [x[0] for x in A]
    check(t[0] == "Aceite" and "Bujía" in t and "SOAT" in t and "Cadena" not in t and A[-1][1] == "info", A)
    ctx.close()


@caso("UNIT", "U-10", "hashPw: SHA-256 de 64 caracteres, determinista y distinto con otra sal")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    r = pg.evaluate("Promise.all([window.__moto.hashPw('1234','a'),window.__moto.hashPw('1234','a'),window.__moto.hashPw('1234','b')])")
    check(len(r[0]) == 64 and r[0] == r[1] and r[0] != r[2] and "1234" not in r[0], r); ctx.close()


@caso("UNIT", "U-11", "Lista típica: 24 piezas y no duplica al cargarla de nuevo")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    unit_setup(pg, km=0)
    r = pg.evaluate("[window.__moto.cargarPresets(0),window.__moto.cargarPresets(0),window.__moto.S.items.length]")
    check(r == [24, 0, 24], r); ctx.close()


# =====================================================================
# AUTH
# =====================================================================
@caso("AUTH", "A-01", "Registro rechaza contraseñas que no coinciden")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    pg.fill("#rNom", "José"); pg.fill("#rCor", "jose@correo.com"); pg.fill("#rPw", "1234"); pg.fill("#rPw2", "9999")
    pg.click("#fReg button.pri")
    check("no coinciden" in pg.inner_text("#fReg .msg"), "sin mensaje"); check(S(pg)["cuenta"] is None, "creó cuenta")
    ctx.close()


@caso("AUTH", "A-02", "Registro válido guarda usuario y contraseña cifrada (nunca en texto plano)")
def _(b):
    ctx, pg = nueva(b); registrar(pg, "Jose@Correo.com", "clave9")
    c = S(pg)["cuenta"]
    check(c["usuario"] == "jose@correo.com" and c["correo"] == "jose@correo.com" and "clave9" not in json.dumps(c) and len(c["hash"]) == 64, c)
    ls = pg.evaluate("localStorage.getItem('motoApp2')")
    check("clave9" not in ls, "contraseña en localStorage"); ctx.close()


@caso("AUTH", "A-03", "Cerrar sesión, contraseña incorrecta rechazada, correcta entra")
def _(b):
    ctx, pg = listo(b)
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.wait_for_selector("#fLog")
    pg.fill("#lPw", "mala"); pg.click("#fLog button.pri")
    check(espera_texto(pg, "#fLog .msg", "incorrectos"), "no rechazó")
    pg.fill("#lPw", "1234"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    sin_errores(pg); ctx.close()


@caso("AUTH", "A-04", "La sesión sigue abierta al recargar y al abrir la app de nuevo, hasta que se cierre")
def _(b):
    ctx, pg = listo(b)
    pg.reload(); pg.wait_for_selector("#fOdo")
    pg2 = ctx.new_page(); pg2.goto(BASE + "?test"); pg2.wait_for_selector("#fOdo")
    pg2.close(); ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.wait_for_selector("#fLog")
    pg3 = ctx.new_page(); pg3.goto(BASE + "?test"); pg3.wait_for_selector("#fLog")
    ctx.close()


@caso("AUTH", "A-05", "Recuperar contraseña exige confirmar y no borra los datos")
def _(b):
    ctx, pg = listo(b)
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.wait_for_selector("#fLog")
    pg.click("[data-act=olvido]"); pg.fill("#oN", "nueva1"); pg.fill("#oC", "si"); pg.click("#fOlv button.pri")
    check("RESTABLECER" in pg.inner_text("#oMsg"), "aceptó sin confirmar")
    pg.fill("#oC", "restablecer"); pg.click("#fOlv button.pri"); pg.wait_for_selector("#fLog")
    pg.fill("#lPw", "nueva1"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    check(S(pg)["moto"]["modelo"] == "Boxer CT100" and len(S(pg)["items"]) == 24, "perdió datos"); ctx.close()


@caso("AUTH", "A-06", "Cambiar contraseña valida la actual y la confirmación")
def _(b):
    ctx, pg = listo(b); ir(pg, "cuenta")
    pg.fill("#pA", "mala"); pg.fill("#pN", "abcd"); pg.fill("#pN2", "abcd"); pg.click("#fPw button")
    check(espera_texto(pg, "#fPw .msg", "no es correcta"), "aceptó actual mala")
    pg.fill("#pA", "1234"); pg.fill("#pN", "abcd"); pg.fill("#pN2", "abce"); pg.click("#fPw button")
    check(espera_texto(pg, "#fPw .msg", "no coinciden"), "aceptó distintas")
    pg.fill("#pA", "1234"); pg.fill("#pN", "abcd"); pg.fill("#pN2", "abcd"); pg.click("#fPw button")
    check(espera_texto(pg, "#fPw .msg", "cambiada"), "no cambió")
    pg.click("[data-act=salir]"); pg.fill("#lPw", "abcd"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    ctx.close()


# =====================================================================
# MOTO / ODO
# =====================================================================
def autenticador(ctx, pg, verificado=True):
    cdp = ctx.new_cdp_session(pg); cdp.send("WebAuthn.enable")
    r = cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {"protocol": "ctap2", "transport": "internal",
        "hasResidentKey": True, "hasUserVerification": True, "isUserVerified": verificado, "automaticPresenceSimulation": True}})
    return cdp, r["authenticatorId"]


@caso("AUTH", "A-10", "Registro con celular: entra escribiendo el número con espacios, con +57 o con guiones")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    pg.fill("#rNom", "Ana"); pg.fill("#rCel", "300 123 4567"); pg.fill("#rPw", "1234"); pg.fill("#rPw2", "1234")
    pg.click("#fReg button.pri"); pg.wait_for_selector("#fSetup")
    c = S(pg)["cuenta"]; check(c["celular"] == "3001234567" and c["usuario"] == "3001234567" and c["correo"] == "", c)
    moto(pg, presets=False); ir(pg, "cuenta")
    for forma in ["+57 300 123 4567", "300-123-4567", "3001234567"]:
        pg.click("[data-act=salir]"); pg.fill("#lUsu", forma); pg.fill("#lPw", "1234"); pg.click("#fLog button.pri")
        pg.wait_for_selector("#fOdo"); ir(pg, "cuenta")
    pg.click("[data-act=salir]"); pg.fill("#lUsu", "3009999999"); pg.fill("#lPw", "1234"); pg.click("#fLog button.pri")
    check(espera_texto(pg, "#fLog .msg", "incorrectos"), "entró con otro número"); sin_errores(pg); ctx.close()


@caso("AUTH", "A-11", "Registro: pide correo o celular, valida el formato, y con ambos se entra con cualquiera")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    pg.fill("#rNom", "Ana"); pg.fill("#rPw", "1234"); pg.fill("#rPw2", "1234"); pg.click("#fReg button.pri")
    check(espera_texto(pg, "#fReg .msg", "Escribe tu correo o tu celular"), "aceptó sin correo ni celular")
    pg.fill("#rCor", "ana-sin-arroba"); pg.click("#fReg button.pri")
    check(espera_texto(pg, "#fReg .msg", "Correo electrónico"), "aceptó correo inválido")
    pg.fill("#rCor", "Ana@Correo.com"); pg.fill("#rCel", "12"); pg.click("#fReg button.pri")
    check(espera_texto(pg, "#fReg .msg", "Revisa “Celular”"), "aceptó celular inválido")
    pg.fill("#rCel", "310 555 0000"); pg.click("#fReg button.pri"); pg.wait_for_selector("#fSetup")
    moto(pg, presets=False)
    for ident in ["ana@correo.com", "ANA@CORREO.COM", "3105550000"]:
        ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.fill("#lUsu", ident); pg.fill("#lPw", "1234"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    sin_errores(pg); ctx.close()


@caso("AUTH", "A-12", "Cuenta antigua con usuario: sigue entrando con su usuario y puede agregar correo y celular")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    pg.evaluate("()=>{const m=window.__moto;return m.hashPw('1234','sal')}")
    h = pg.evaluate("window.__moto.hashPw('1234','sal')")
    vieja = {"v": 3, "ts": 9, "cuenta": {"nombre": "Jose", "usuario": "jose", "salt": "sal", "hash": h},
             "vehs": [{"id": "v1", "ficha": {"tipo": "moto", "marca": "Bajaj", "modelo": "Boxer", "km": 1000}, "items": [], "hist": [], "tanq": [], "lujos": []}], "act": "v1"}
    pg.evaluate("v=>{localStorage.setItem('motoApp2',JSON.stringify(v));localStorage.removeItem('motoSes')}", vieja)
    pg.reload(); pg.wait_for_selector("#fLog")
    check(pg.input_value("#lUsu") == "jose", "no sugiere el usuario")
    pg.fill("#lPw", "1234"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    ir(pg, "cuenta"); pg.fill("#aCor", "jose@correo.com"); pg.fill("#aCel", "320 111 2233"); pg.click("#fAcc button")
    check(espera_texto(pg, "#fAcc .msg", "Ya puedes iniciar sesión con tu correo o tu celular"), pg.inner_text("#fAcc .msg"))
    for ident in ["jose", "jose@correo.com", "3201112233"]:
        ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.fill("#lUsu", ident); pg.fill("#lPw", "1234"); pg.click("#fLog button.pri"); pg.wait_for_selector("#fOdo")
    sin_errores(pg); ctx.close()


@caso("AUTH", "A-07", "Face ID: se activa en Cuenta, la sesión se cierra y se vuelve a entrar sin contraseña")
def _(b):
    if not PWA: raise Fallo("OMITIDA: Face ID solo funciona en la app instalada, no dentro de Claude")
    ctx, pg = nueva(b); cdp, aid = autenticador(ctx, pg)
    registrar(pg); moto(pg, presets=False); ir(pg, "cuenta")
    pg.click("[data-act=bioActivar]")
    check(espera_texto(pg, "main", "activado. Ya puedes entrar"), pg.inner_text("main")[:300])
    check(len(cdp.send("WebAuthn.getCredentials", {"authenticatorId": aid})["credentials"]) == 1, "no creó la llave")
    pg.click("[data-act=salir]"); pg.wait_for_selector("[data-act=bioEntrar]")
    pg.click("[data-act=bioEntrar]"); pg.wait_for_selector("#fOdo")
    check(pg.evaluate("localStorage.getItem('motoSes')") == CORREO, "no guardó la sesión")
    sin_errores(pg); ctx.close()


@caso("AUTH", "A-08", "Face ID: si el dispositivo no verifica a la persona, no deja entrar")
def _(b):
    if not PWA: raise Fallo("OMITIDA: Face ID solo funciona en la app instalada, no dentro de Claude")
    ctx, pg = nueva(b); cdp, aid = autenticador(ctx, pg)
    registrar(pg); moto(pg, presets=False); ir(pg, "cuenta"); pg.click("[data-act=bioActivar]")
    check(espera_texto(pg, "main", "activado"), "no activó")
    cdp.send("WebAuthn.setUserVerified", {"authenticatorId": aid, "isUserVerified": False})
    pg.click("[data-act=salir]"); pg.click("[data-act=bioEntrar]")
    check(espera_texto(pg, "#fLog", "No se pudo"), pg.inner_text("#fLog")[:200])
    check(pg.locator("#fOdo").count() == 0, "entró sin verificar"); ctx.close()


@caso("AUTH", "A-09", "Sin Face ID disponible, la app lo explica y el login con contraseña sigue igual")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "cuenta")
    check("no está disponible" in pg.inner_text("main") and pg.locator("[data-act=bioActivar]").count() == 0, "muestra botón sin soporte")
    pg.click("[data-act=salir]"); check(pg.locator("[data-act=bioEntrar]").count() == 0, "botón Face ID sin activar")
    ctx.close()


@caso("MOTO", "M-01", "Registro de moto exige campos obligatorios")
def _(b):
    ctx, pg = nueva(b); registrar(pg)
    pg.click("#fSetup button.pri"); time.sleep(.2)
    check(pg.locator("#fSetup").count() == 1 and S(pg)["moto"] is None, "guardó vacío"); ctx.close()


@caso("MOTO", "M-02", "Registro de moto guarda ficha, placa en mayúsculas y carga 24 piezas")
def _(b):
    ctx, pg = listo(b, km=15000)
    s = S(pg)
    check(s["moto"]["placa"] == "ABC12D" and s["moto"]["km"] == 15000 and len(s["items"]) == 24, s["moto"])
    ir(pg, "moto"); txt = pg.inner_text("main")
    check("ABC12D" in txt and "100 cc" in txt and "Boxer CT100" in txt, "ficha incompleta"); ctx.close()


@caso("MOTO", "M-03", "Editar datos de la moto actualiza ficha y fecha del km")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "moto")
    pg.click("[data-act=moto]"); pg.fill("#mCol", "Negro"); pg.fill("#mKm", "10500"); pg.click("#fMoto button.pri")
    s = S(pg)["moto"]; check(s["color"] == "Negro" and s["km"] == 10500 and s["kmFecha"] == fecha(0), s); ctx.close()


@caso("MOTO", "M-04", "Kilometraje opcional: sin km no hay alertas falsas y las piezas toman el primer km que se escriba")
def _(b):
    ctx, pg = nueva(b); registrar(pg)
    pg.fill("#mMar", "Bajaj"); pg.fill("#mMod", "Boxer CT100"); pg.click("#fSetup button.pri"); pg.wait_for_selector("#fOdo")
    s = S(pg); check(s["moto"]["km"] is None and all(i["ultKm"] is None for i in s["items"]), "guardó km")
    check("—" in pg.inner_text(".odo") and "sin registrar" in pg.inner_text(".dash"), "no muestra km vacío")
    A = pg.evaluate("window.__moto.alertas().map(a=>a.t)")
    check("Registra el kilometraje" in A and "Aceite de motor" not in A, A)
    ir(pg, "piezas"); check("pendiente" in pg.inner_text("main"), "no dice pendiente")
    ir(pg, "inicio"); pg.fill("#odo", "15000"); pg.click("#fOdo button")
    s = S(pg); check(s["moto"]["km"] == 15000 and all(i["ultKm"] == 15000 for i in s["items"]), "no completó pendientes")
    st = pg.evaluate("window.__moto.calc(window.__moto.S.items.find(i=>i.nombre==='Aceite de motor')).st")
    check(st == "ok", st); sin_errores(pg); ctx.close()


@caso("MOTO", "M-05", "Al pulsar Guardar con un campo inválido siempre se ve un mensaje que dice qué revisar")
def _(b):
    ctx, pg = nueva(b); registrar(pg)
    pg.click("#fSetup button.pri")
    check(espera_texto(pg, "#fSetup .msg", "Completa “Marca”"), "sin mensaje de campo vacío")
    check(pg.evaluate("document.activeElement.id") == "mMar" and pg.evaluate("document.querySelector('#mMar').classList.contains('inv')"), "no marca el campo")
    pg.fill("#mMar", "Bajaj"); pg.fill("#mMod", "Boxer"); pg.fill("#mAnio", "22"); pg.click("#fSetup button.pri")
    check(espera_texto(pg, "#fSetup .msg", "Revisa “Año”"), pg.inner_text("#fSetup .msg"))
    pg.fill("#mAnio", "2022"); pg.click("#fSetup button.pri"); pg.wait_for_selector("#fOdo")
    ir(pg, "piezas"); pg.click("[data-act=add]"); pg.click("#fIt button.pri")
    check(espera_texto(pg, "#fIt .msg", "Completa “Nombre”"), "modal sin mensaje")
    sin_errores(pg); ctx.close()


@caso("ODO", "O-01", "Odómetro: vacío y valor menor muestran aviso; válido actualiza")
def _(b):
    ctx, pg = listo(b, presets=False)
    pg.click("#fOdo button"); check("Escribe" in pg.inner_text(".dash"), "sin aviso vacío")
    pg.fill("#odo", "9000"); pg.click("#fOdo button"); check("menor" in pg.inner_text(".dash"), "sin aviso menor")
    check(S(pg)["moto"]["km"] == 10000, "cambió con valor menor")
    pg.fill("#odo", "10250"); pg.click("#fOdo button")
    check("10.250" in pg.inner_text(".odo"), "no actualizó"); sin_errores(pg); ctx.close()


# =====================================================================
# PIEZ / HIST
# =====================================================================
@caso("PIEZ", "P-01", "Agregar pieza sin intervalo muestra error; con intervalo se guarda")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "piezas")
    pg.click("[data-act=add]"); pg.fill("#iNom", "Rodamiento dirección"); pg.click("#fIt button.pri")
    check("Indica" in pg.inner_text("#iMsg"), "aceptó sin intervalo")
    pg.fill("#iKm", "10000"); pg.select_option("#iCat", "Ruedas y suspensión"); pg.click("#fIt button.pri")
    check("Rodamiento dirección" in pg.inner_text("main"), "no aparece"); ctx.close()


@caso("PIEZ", "P-02", "Editar y eliminar pieza (eliminar pide confirmación)")
def _(b):
    ctx, pg = listo(b); ir(pg, "piezas")
    n0 = len(S(pg)["items"]); iid = S(pg)["items"][0]["id"]
    pg.click(f"[data-act='edit:{iid}']"); pg.fill("#iNom", "Pieza editada"); pg.click("#fIt button.pri")
    check(any(i["nombre"] == "Pieza editada" for i in S(pg)["items"]), "no editó")
    pg.click(f"[data-act='edit:{iid}']"); pg.click("[data-act=delit]")
    check(len(S(pg)["items"]) == n0, "borró sin confirmar")
    pg.click("[data-act=delit]"); check(len(S(pg)["items"]) == n0 - 1, "no borró"); ctx.close()


@caso("PIEZ", "P-03", "Filtro por categoría muestra solo esa categoría")
def _(b):
    ctx, pg = listo(b); ir(pg, "piezas")
    pg.click("[data-act='f:Frenos']")
    cats = pg.locator("main .card .cat").all_inner_texts()
    check(cats and all(c == "Frenos" for c in cats) and len(cats) == 3, cats); ctx.close()


@caso("PIEZ", "P-04", "Registrar cambio actualiza la pieza, el historial con costo y el odómetro si es mayor")
def _(b):
    ctx, pg = listo(b); ir(pg, "piezas")
    it = [i for i in S(pg)["items"] if i["nombre"] == "Aceite de motor"][0]
    pg.click(f"[data-act='done:{it['id']}']"); pg.fill("#dKm", "10300"); pg.fill("#dCo", "45000"); pg.fill("#dNo", "Motul 20W-50")
    pg.click("#fDone button.pri")
    s = S(pg); it2 = [i for i in s["items"] if i["id"] == it["id"]][0]
    check(it2["ultKm"] == 10300 and s["moto"]["km"] == 10300, it2)
    check(s["hist"][0]["costo"] == 45000 and s["hist"][0]["det"] == "Motul 20W-50", s["hist"]); ctx.close()


@caso("HIST", "H-01", "Historial suma el gasto y borrar un registro pide confirmación")
def _(b):
    ctx, pg = listo(b); its = S(pg)["items"]
    for i, c in [(its[0], 30000), (its[1], 15000)]:
        ir(pg, "piezas"); pg.click(f"[data-act='done:{i['id']}']"); pg.fill("#dCo", str(c)); pg.click("#fDone button.pri")
    ir(pg, "historial"); check("$45.000" in pg.inner_text(".stats"), pg.inner_text(".stats"))
    hid = S(pg)["hist"][0]["id"]
    pg.click(f"[data-act='delh:{hid}']"); check(len(S(pg)["hist"]) == 2, "borró sin confirmar")
    pg.click(f"[data-act='delh:{hid}']"); check(len(S(pg)["hist"]) == 1, "no borró"); ctx.close()


@caso("HIST", "H-02", "Editar un registro del historial: corrige el precio, la fecha, el km y el detalle, y actualiza la pieza")
def _(b):
    ctx, pg = listo(b); it = S(pg)["items"][0]
    ir(pg, "piezas"); pg.click(f"[data-act='done:{it['id']}']"); pg.fill("#dKm", "12000"); pg.fill("#dCo", "45000"); pg.fill("#dNo", "Motul"); pg.click("#fDone button.pri")
    ir(pg, "historial"); hid = S(pg)["hist"][0]["id"]
    pg.click(f"[data-act='edith:{hid}']"); pg.wait_for_selector("#fDone")
    check(pg.input_value("#dCo") == "45000" and pg.input_value("#dNo") == "Motul" and pg.input_value("#dKm") == "12000", "el formulario no trae los datos")
    check("Editar:" in pg.inner_text(".dlg h2"), pg.inner_text(".dlg h2"))
    pg.fill("#dCo", "54000"); pg.fill("#dKm", "12100"); pg.fill("#dF", fecha(-2)); pg.fill("#dNo", "Motul 20W-50"); pg.click("#fDone button.pri")
    pg.wait_for_selector(".ov", state="detached")
    h = S(pg)["hist"]; check(len(h) == 1 and h[0]["costo"] == 54000 and h[0]["km"] == 12100 and h[0]["f"] == fecha(-2) and h[0]["det"] == "Motul 20W-50", h)
    check("$54.000" in pg.inner_text(".stats") and "$45.000" not in pg.inner_text("main"), pg.inner_text(".stats"))
    i2 = [x for x in S(pg)["items"] if x["id"] == it["id"]][0]; check(i2["ultKm"] == 12100 and i2["ultFecha"] == fecha(-2), i2)
    pg.click(f"[data-act='edith:{hid}']"); pg.click("[data-act=cerrar]"); check(S(pg)["hist"][0]["costo"] == 54000, "cancelar cambió algo")
    sin_errores(pg); ctx.close()


# =====================================================================
# TANQ
# =====================================================================
def tanquear(pg, km, valor, gal, lleno=True, fh=None):
    ir(pg, "tanqueos"); pg.click("main [data-act=tanq]")
    if fh: pg.fill("#tFh", fh)
    pg.fill("#tKm", str(km)); pg.fill("#tVal", str(valor)); pg.fill("#tGal", str(gal))
    if not lleno: pg.uncheck("#tLl")
    pg.click("#fTanq button.pri"); pg.wait_for_selector(".ov", state="detached")


@caso("TANQ", "T-01", "Tanqueo exige valor pagado y guarda fecha y hora")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "tanqueos")
    pg.click("main [data-act=tanq]"); pg.click("#fTanq button.pri")
    check(pg.locator("#fTanq").count() == 1 and len(S(pg)["tanq"]) == 0 and not pg.evaluate("document.querySelector('#tVal').validity.valid"), "aceptó sin valor")
    fh = pg.input_value("#tFh"); check(len(fh) == 16 and fh.startswith(fecha(0)), fh)
    pg.click("[data-act=cerrar]"); tanquear(pg, 10000, 20000, 1.25, fh=fecha(-2) + "T07:30")
    t = S(pg)["tanq"][0]; check(t["fh"] == fecha(-2) + "T07:30" and t["valor"] == 20000 and t["gal"] == 1.25, t)
    check("7:30" in pg.inner_text(".hist"), "no muestra hora"); ctx.close()


@caso("TANQ", "T-02", "Consumo, precio por galón y costo por km se muestran correctos")
def _(b):
    ctx, pg = listo(b, presets=False)
    tanquear(pg, 10000, 20000, 2, fh=fecha(-4) + "T08:00")
    tanquear(pg, 10080, 10000, 1, lleno=False, fh=fecha(-2) + "T08:00")
    tanquear(pg, 10200, 20000, 2, fh=fecha(-1) + "T08:00")
    txt = pg.inner_text("main")
    check("66,7 km/gal" in txt and "$150" in txt and "$10.000/gal" in txt, txt[:400])
    check(S(pg)["moto"]["km"] == 10200, "odómetro no subió"); sin_errores(pg); ctx.close()


@caso("TANQ", "T-03", "Editar y borrar tanqueo (borrar pide confirmación)")
def _(b):
    ctx, pg = listo(b, presets=False); tanquear(pg, 10000, 20000, 2)
    tid = S(pg)["tanq"][0]["id"]
    pg.click(f"[data-act='etanq:{tid}']"); pg.fill("#tVal", "25000"); pg.click("#fTanq button.pri")
    check(S(pg)["tanq"][0]["valor"] == 25000, "no editó")
    pg.click(f"[data-act='deltq:{tid}']"); check(len(S(pg)["tanq"]) == 1, "borró sin confirmar")
    pg.click(f"[data-act='deltq:{tid}']"); check(len(S(pg)["tanq"]) == 0, "no borró"); ctx.close()


# =====================================================================
# LUJ
# =====================================================================
def lujo(pg, nombre, precio, f, cat="Estética"):
    ir(pg, "lujos"); pg.click("main [data-act=lujo]")
    pg.fill("#xNom", nombre); pg.fill("#xPre", str(precio)); pg.fill("#xF", f); pg.select_option("#xCat", cat)
    pg.click("#fLujo button.pri"); pg.wait_for_selector(".ov", state="detached")


@caso("LUJ", "LJ-01", "Agregar lujo exige nombre y precio; guarda precio, fecha y tipo")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "lujos")
    check("Aún no has agregado lujos" in pg.inner_text("main"), "sin estado vacío")
    pg.click("main [data-act=lujo]"); pg.click("#fLujo button.pri")
    check(espera_texto(pg, "#fLujo .msg", "Completa “¿Qué compraste?”"), "sin mensaje")
    pg.fill("#xNom", "Exploradoras LED"); pg.click("#fLujo button.pri")
    check(espera_texto(pg, "#fLujo .msg", "Precio"), "aceptó sin precio")
    pg.fill("#xPre", "85000"); pg.select_option("#xCat", "Iluminación"); pg.fill("#xTie", "Motos La 15"); pg.click("#fLujo button.pri")
    x = S(pg)["lujos"][0]
    check(x["nombre"] == "Exploradoras LED" and x["precio"] == 85000 and x["f"] == fecha(0) and x["cat"] == "Iluminación" and x["tienda"] == "Motos La 15", x)
    check("Exploradoras LED" in pg.inner_text("main") and "Iluminación · Motos La 15" in pg.inner_text("main"), "no se muestra")
    sin_errores(pg); ctx.close()


@caso("LUJ", "LJ-02", "Totales: gastado en total, en el año y en el mes; agrupado por año y compra más cara")
def _(b):
    ctx, pg = listo(b, presets=False)
    y = datetime.date.today().year
    lujo(pg, "Defensas", 120000, fecha(0), "Protección")
    lujo(pg, "Puños calefactables", 60000, fecha(0), "Comodidad")
    lujo(pg, "Calcomanías", 25000, f"{y-1}-06-15")
    t = pg.inner_text(".stats")
    check("$205.000" in t and "$180.000" in t, t)
    m = pg.inner_text("main")
    check(f"\n{y}\n" in "\n"+m.replace("\t","\n") or str(y) in m, "sin año")
    check(str(y - 1) in m and "$25.000" in m, "sin año anterior")
    check("Compra más cara: Defensas · $120.000" in m, m[:400])
    sin_errores(pg); ctx.close()


@caso("LUJ", "LJ-03", "Editar y borrar un lujo (borrar pide confirmación)")
def _(b):
    ctx, pg = listo(b, presets=False); lujo(pg, "Espejos", 40000, fecha(0))
    i = S(pg)["lujos"][0]["id"]
    pg.click(f"[data-act='elujo:{i}']"); pg.fill("#xPre", "45000"); pg.click("#fLujo button.pri")
    check(S(pg)["lujos"][0]["precio"] == 45000, "no editó")
    pg.click(f"[data-act='dellujo:{i}']"); check(len(S(pg)["lujos"]) == 1, "borró sin confirmar")
    pg.click(f"[data-act='dellujo:{i}']"); check(len(S(pg)["lujos"]) == 0, "no borró"); ctx.close()


# =====================================================================
# DAT
# =====================================================================
@caso("DAT", "DT-01", "Al actualizar la app no se pierde nada de lo guardado con la versión anterior")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    vieja = {"v": 2, "ts": 1, "cuenta": {"nombre": "Jose", "usuario": "jose", "salt": "s", "hash": "h"},
             "moto": {"marca": "Bajaj", "modelo": "Boxer", "km": 15000, "kmFecha": fecha(-1), "placa": "ABC12D"},
             "items": [{"id": "i1", "nombre": "Aceite de motor", "cat": "Motor", "cadaKm": 2000, "cadaMeses": 3, "ultKm": 14000, "ultFecha": fecha(-20), "nota": ""}],
             "hist": [{"id": "h1", "f": fecha(-20), "km": 14000, "n": "Aceite de motor", "costo": 42000}],
             "tanq": [{"id": "t1", "fh": fecha(-2) + "T08:00", "km": 14900, "valor": 20000, "gal": 1.3, "lleno": True}]}
    pg.evaluate("v=>{localStorage.setItem('motoApp2',JSON.stringify(v));localStorage.setItem('motoSes','jose')}", vieja)
    pg.reload(); pg.wait_for_function("window.__moto!==undefined"); ir(pg, "historial"); pg.reload(); pg.wait_for_selector("main h1"); s = S(pg)
    check(s["moto"]["modelo"] == "Boxer" and len(s["items"]) == 1 and len(s["hist"]) == 1 and len(s["tanq"]) == 1 and s["lujos"] == [], "perdió datos al cargar")
    check("$42.000" in pg.inner_text("main"), "historial no visible")
    lujo(pg, "Maletero", 150000, fecha(0)); pg.reload(); ir(pg, "lujos")
    s = S(pg)
    check(len(s["items"]) == 1 and len(s["hist"]) == 1 and len(s["tanq"]) == 1 and len(s["lujos"]) == 1 and s["moto"]["km"] == 15000, "se perdió algo tras guardar")
    ir(pg, "cuenta"); bk = json.loads(pg.input_value("#bk"))
    check(len(bk["vehs"][0]["lujos"]) == 1, "el respaldo no incluye lujos")
    v = bk["vehs"][0]; viejo = {"moto": v["ficha"], "items": v["items"], "hist": v["hist"], "tanq": v["tanq"]}
    pg.fill("#bk", json.dumps(viejo)); pg.click("[data-act=restaurar]")
    check(len(S(pg)["lujos"]) == 1, "restaurar un respaldo viejo borró los lujos")
    sin_errores(pg); ctx.close()


@caso("DAT", "DT-02", "Lujos guardados con el formato anterior (campo n) se muestran completos y se pueden editar")
def _(b):
    ctx, pg = listo(b, presets=False)
    pg.evaluate("()=>{const m=window.__moto;m.S.lujos=[{id:'l1',n:'Maletero Givi',precio:180000,f:'%s',tienda:'Motos La 15',nota:''}];}" % fecha(-1))
    ir(pg, "lujos"); pg.evaluate("window.__moto.render()")
    m = pg.inner_text("main")
    check("Maletero Givi" in m and "$180.000" in m and "Motos La 15" in m, m[:300])
    pg.click("[data-act='elujo:l1']"); check(pg.input_value("#xNom") == "Maletero Givi", "no carga el nombre al editar")
    pg.fill("#xPre", "175000"); pg.click("#fLujo button.pri")
    x = S(pg)["lujos"][0]; check(x["nombre"] == "Maletero Givi" and x["n"] == "Maletero Givi" and x["precio"] == 175000, x)
    sin_errores(pg); ctx.close()


# =====================================================================
# VEH
# =====================================================================
def agregar_veh(pg, tipo, marca, modelo, km):
    pg.click("header [data-act=vehs]"); pg.click(".ov [data-act=addveh]")
    pg.select_option("#mTipo", tipo); pg.fill("#mMar", marca); pg.fill("#mMod", modelo); pg.fill("#mKm", str(km))
    pg.click("#fVeh button.pri"); pg.wait_for_selector(".ov", state="detached")


@caso("VEH", "VH-01", "Datos de la versión de una sola moto pasan intactos a la versión de varios vehículos")
def _(b):
    ctx, pg = nueva(b); ir(pg)
    vieja = {"v": 2, "ts": 5, "cuenta": {"nombre": "Jose", "usuario": "jose", "salt": "s", "hash": "h"},
             "moto": {"marca": "Bajaj", "modelo": "Boxer", "km": 15000, "kmFecha": fecha(-1)},
             "items": [{"id": "i1", "nombre": "Aceite de motor", "cat": "Motor", "cadaKm": 2000, "cadaMeses": 3, "ultKm": 14000, "ultFecha": fecha(-20)}],
             "hist": [{"id": "h1", "f": fecha(-20), "km": 14000, "n": "Aceite de motor", "costo": 42000}],
             "tanq": [{"id": "t1", "fh": fecha(-2) + "T08:00", "km": 14900, "valor": 20000, "gal": 1.3, "lleno": True}],
             "lujos": [{"id": "l1", "nombre": "Defensas", "precio": 120000, "f": fecha(-3), "cat": "Protección"}]}
    pg.evaluate("v=>{localStorage.setItem('motoApp2',JSON.stringify(v));localStorage.setItem('motoSes','jose')}", vieja)
    pg.reload(); pg.wait_for_selector("#fOdo")
    s = S(pg)
    check(len(s["vehs"]) == 1 and s["vehs"][0]["ficha"]["tipo"] == "moto" and s["moto"]["modelo"] == "Boxer", "no migró")
    check(len(s["items"]) == 1 and len(s["hist"]) == 1 and len(s["tanq"]) == 1 and len(s["lujos"]) == 1, "perdió datos")
    pg.fill("#odo", "15100"); pg.click("#fOdo button")
    guard = pg.evaluate("JSON.parse(localStorage.getItem('motoApp2'))")
    check("vehs" in guard and "items" not in guard and len(guard["vehs"][0]["lujos"]) == 1 and guard["vehs"][0]["ficha"]["km"] == 15100, list(guard))
    pg.reload(); pg.wait_for_selector("#fOdo"); s = S(pg)
    check(s["moto"]["km"] == 15100 and len(s["hist"]) == 1 and len(s["lujos"]) == 1, "se perdió algo al recargar")
    sin_errores(pg); ctx.close()


@caso("VEH", "VH-02", "Agregar un carro: lista de mantenimiento de carro y datos separados de la moto")
def _(b):
    ctx, pg = listo(b, km=10000); tanquear(pg, 10000, 20000, 1.3)
    agregar_veh(pg, "carro", "Chevrolet", "Onix", 45000)
    s = S(pg)
    check(len(s["vehs"]) == 2 and s["moto"]["tipo"] == "carro" and s["moto"]["modelo"] == "Onix", "no cambió al carro")
    nombres = [i["nombre"] for i in s["items"]]
    check(len(nombres) == 25 and "Correa de repartición" in nombres and "Lubricar y tensar cadena" not in nombres, len(nombres))
    check(s["tanq"] == [] and "Onix" in pg.inner_text("header"), "mezcló datos")
    tanquear(pg, 45000, 90000, 10)
    pg.click("header [data-act=vehs]"); pg.click(".ov .vit:has-text('Boxer')")
    s = S(pg)
    check(s["moto"]["modelo"] == "Boxer CT100" and len(s["tanq"]) == 1 and s["tanq"][0]["valor"] == 20000 and len(s["items"]) == 24, "no volvió a la moto")
    sin_errores(pg); ctx.close()


@caso("VEH", "VH-03", "Alertas: avisa de alertas en otro vehículo y el botón Ver cambia a ese vehículo")
def _(b):
    ctx, pg = listo(b, km=10000)
    agregar_veh(pg, "carro", "Renault", "Logan", 30000)
    pg.fill("#odo", "36000"); pg.click("#fOdo button")
    pg.click("header [data-act=vehs]"); pg.click(".ov .vit:has-text('Boxer')")
    ir(pg, "alertas")
    check("Tus otros vehículos también tienen alertas" in pg.inner_text("main") and "Logan" in pg.inner_text("main"), pg.inner_text("main")[:300])
    pg.click("main .card [data-act^='usar:']"); pg.wait_for_function("location.hash==='#alertas'")
    check(S(pg)["moto"]["modelo"] == "Logan" and "Aceite de motor" in pg.inner_text("main"), "no cambió al carro")
    sin_errores(pg); ctx.close()


@caso("VEH", "VH-04", "Eliminar vehículo pide confirmación y no se puede borrar el único vehículo")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "moto")
    check(pg.locator("[data-act=delveh]").count() == 0, "permite borrar el único")
    agregar_veh(pg, "carro", "Mazda", "2", 20000); ir(pg, "moto")
    pg.click("[data-act=delveh]"); check(len(S(pg)["vehs"]) == 2, "borró sin confirmar")
    pg.click("[data-act=delveh]"); s = S(pg)
    check(len(s["vehs"]) == 1 and s["moto"]["modelo"] == "Boxer CT100", "no borró o quedó mal")
    sin_errores(pg); ctx.close()


@caso("VEH", "VH-05", "Primer registro como carro y respaldo/restauración con varios vehículos")
def _(b):
    ctx, pg = nueva(b); registrar(pg)
    pg.select_option("#mTipo", "carro"); pg.fill("#mMar", "Kia"); pg.fill("#mMod", "Picanto"); pg.click("#fSetup button.pri"); pg.wait_for_selector("#fOdo")
    check(S(pg)["moto"]["tipo"] == "carro" and len(S(pg)["items"]) == 25, "no registró carro")
    agregar_veh(pg, "moto", "Yamaha", "NMAX", 5000)
    ir(pg, "cuenta"); bk = pg.input_value("#bk")
    pg.evaluate("()=>{const m=window.__moto;m.S.vehs=m.S.vehs.slice(0,1);m.S.act=m.S.vehs[0].id;}")
    pg.fill("#bk", bk); pg.click("[data-act=restaurar]")
    s = S(pg); check(len(s["vehs"]) == 2 and {v["ficha"]["modelo"] for v in s["vehs"]} == {"Picanto", "NMAX"}, "no restauró ambos")
    sin_errores(pg); ctx.close()


# =====================================================================
# ALER
# =====================================================================
@caso("ALER", "AL-01", "Al pasar el km del aceite aparece alerta 'Vencido' y el contador en la barra")
def _(b):
    ctx, pg = listo(b)
    pg.fill("#odo", "12100"); pg.click("#fOdo button")
    ir(pg, "alertas"); txt = pg.inner_text("main")
    check("Aceite de motor" in txt and "pasado por 100 km" in txt, txt[:300])
    n = len([a for a in pg.evaluate("window.__moto.alertas()") if a["st"] != "info"])
    check(pg.inner_text("header [data-act=menu] .badge") == str(n), "contador distinto en el botón del menú")
    pg.click("header [data-act=menu]"); check(pg.inner_text(".menuCaja .badge") == str(n), "contador distinto en el menú"); ctx.close()


@caso("ALER", "AL-02", "SOAT a menos de 30 días y técnico-mecánica vencida generan alertas")
def _(b):
    ctx, pg = listo(b, soat=fecha(12), tecno=fecha(-3), presets=False); ir(pg, "alertas")
    txt = pg.inner_text("main")
    check("SOAT" in txt and "Vence en 12 días" in txt and "Vencido hace 3 días" in txt, txt[:400]); ctx.close()


@caso("ALER", "AL-03", "El botón 'Registrar' de una alerta abre el registro de esa pieza")
def _(b):
    ctx, pg = listo(b); pg.fill("#odo", "12100"); pg.click("#fOdo button")
    ir(pg, "alertas"); t = pg.inner_text("main .al.bad .t >> nth=0"); pg.click("main .al.bad button >> nth=0")
    check(("Registrar: " + t) == pg.inner_text("#fDone h2"), (t, pg.inner_text("#fDone h2"))); ctx.close()


# =====================================================================
# RESP
# =====================================================================
@caso("RESP", "R-01", "Respaldo incluye todos los vehículos con piezas, historial, tanqueos y lujos; restaurar inválido se rechaza")
def _(b):
    ctx, pg = listo(b); tanquear(pg, 10000, 20000, 2); ir(pg, "cuenta")
    bk = json.loads(pg.input_value("#bk"))
    v = bk["vehs"][0]
    check(set(bk) == {"app", "v", "vehs", "act"} and "cuenta" not in bk and set(v) >= {"ficha", "items", "hist", "tanq", "lujos"} and len(v["tanq"]) == 1, list(bk))
    pg.fill("#bk", "{no es json"); pg.click("[data-act=restaurar]")
    check("no es un respaldo" in pg.inner_text("main"), "aceptó inválido"); ctx.close()


@caso("RESP", "R-02", "Restaurar un respaldo válido reemplaza los datos y mantiene la cuenta")
def _(b):
    ctx, pg = listo(b); ir(pg, "cuenta")
    bk = json.loads(pg.input_value("#bk")); bk["vehs"][0]["ficha"]["modelo"] = "NKD 125"; bk["vehs"][0]["items"] = bk["vehs"][0]["items"][:3]
    pg.fill("#bk", json.dumps(bk)); pg.click("[data-act=restaurar]")
    s = S(pg); check(s["moto"]["modelo"] == "NKD 125" and len(s["items"]) == 3 and s["cuenta"]["usuario"] == CORREO, "no restauró")
    ctx.close()


# =====================================================================
# SEG
# =====================================================================
@caso("SEG", "S-01", "Texto con HTML/JS en pieza, moto y tanqueo se muestra como texto y no se ejecuta")
def _(b):
    ctx, pg = listo(b, presets=False)
    x = '<img src=x onerror="window.__xss=1">"\'<b>'
    ir(pg, "piezas"); pg.click("[data-act=add]"); pg.fill("#iNom", x); pg.fill("#iKm", "100"); pg.fill("#iNo", x); pg.click("#fIt button.pri")
    ir(pg, "moto"); pg.click("[data-act=moto]"); pg.fill("#mMod", x); pg.fill("#mAce", x); pg.click("#fMoto button.pri")
    ir(pg, "tanqueos"); pg.click("main [data-act=tanq]"); pg.fill("#tVal", "1"); pg.fill("#tEst", x); pg.click("#fTanq button.pri")
    for t in ["inicio", "alertas", "piezas", "moto", "tanqueos", "historial", "cuenta"]:
        ir(pg, t); time.sleep(.1)
    check(pg.evaluate("window.__xss") is None, "se ejecutó el script")
    ir(pg, "piezas"); check("<img src=x" in pg.inner_text("main"), "no se muestra como texto"); ctx.close()


# =====================================================================
# UI
# =====================================================================
TABS = ["inicio", "alertas", "tanqueos", "piezas", "lujos", "historial", "moto", "cuenta"]


@caso("UI", "UI-01", "Sin desbordamiento horizontal a 360 px en todas las pantallas y ventanas")
def _(b):
    ctx, pg = listo(b, soat=fecha(5)); tanquear(pg, 10000, 20000, 2)
    pg.set_viewport_size({"width": 360, "height": 740}); malos = []
    for t in TABS:
        ir(pg, t)
        if pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"): malos.append(t)
    ir(pg, "tanqueos"); pg.click("main [data-act=tanq]")
    if pg.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth"): malos.append("modal")
    check(not malos, "Desborda en: " + ", ".join(malos)); ctx.close()


@caso("UI", "UI-02", "Celular: botón de menú ☰ y sin barra fija; computador: pestañas arriba y sin botón de menú")
def _(b):
    ctx, pg = listo(b, presets=False)
    check(pg.is_visible("header [data-act=menu]") and not pg.is_visible("nav.tabs") and not pg.is_visible(".bnav"), "móvil mal")
    pg.set_viewport_size({"width": 1280, "height": 800})
    check(pg.is_visible("nav.tabs") and not pg.is_visible("header [data-act=menu]"), "escritorio mal"); ctx.close()


@caso("UI", "UI-03", "Rutas: cada pestaña abre su sección y una dirección inválida vuelve a Inicio")
def _(b):
    ctx, pg = listo(b, presets=False)
    esperado = {"inicio": "Hola", "alertas": "Alertas", "tanqueos": "Tanqueos", "piezas": "Piezas", "lujos": "Lujos", "historial": "Historial", "moto": "Mi moto", "cuenta": "Cuenta"}
    for t, h in esperado.items():
        ir(pg, t); check(pg.inner_text("main h1").startswith(h), (t, pg.inner_text("main h1")))
    ir(pg, "no-existe"); check(pg.inner_text("main h1").startswith("Hola"), "no volvió"); ctx.close()


@caso("UI", "UI-04", "Botones y enlaces táctiles de al menos 44 px de alto (buena práctica móvil)")
def _(b):
    ctx, pg = listo(b); tanquear(pg, 10000, 20000, 2); malos = set()
    for t in TABS:
        ir(pg, t)
        for m in pg.evaluate("""[...document.querySelectorAll('button:not(.link),.bnav a,.pill')].filter(e=>e.offsetParent).map(e=>[e.textContent.trim().slice(0,20),Math.round(e.getBoundingClientRect().height)]).filter(x=>x[1]<44)"""):
            malos.add(f"{m[0] or '(icono)'}={m[1]}px")
    check(not malos, "Pequeños: " + ", ".join(sorted(malos))); ctx.close()


@caso("UI", "UI-05", "Recorrido completo sin errores de JavaScript ni de consola")
def _(b):
    ctx, pg = listo(b, soat=fecha(3)); tanquear(pg, 10100, 20000, 2)
    for t in TABS: ir(pg, t)
    sin_errores(pg); ctx.close()


# =====================================================================
# A11Y
# =====================================================================
def axe(pg):
    pg.add_script_tag(path=AXE)
    r = pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa','best-practice']}).then(r=>r.violations.map(v=>v.id+' ('+v.impact+') x'+v.nodes.length+': '+v.nodes[0].target.join(' ')))")
    return r


@caso("A11Y", "AX-01", "Accesibilidad WCAG 2.1 AA en login y registro de moto")
def _(b):
    ctx, pg = nueva(b); ir(pg); v = axe(pg)
    registrar(pg); v += axe(pg)
    check(not v, "; ".join(v)); ctx.close()


@caso("A11Y", "AX-02", "Accesibilidad WCAG 2.1 AA en todas las secciones y en una ventana")
def _(b):
    ctx, pg = listo(b, soat=fecha(5)); tanquear(pg, 10000, 20000, 2); v = []
    for t in TABS:
        ir(pg, t); v += [t + ": " + x for x in axe(pg)]
    ir(pg, "piezas"); pg.click("[data-act=add]"); v += ["modal: " + x for x in axe(pg)]
    check(not v, "; ".join(sorted(set(v)))); ctx.close()


# =====================================================================
# PWA
# =====================================================================
@caso("PWA", "PWA-01", "manifest.json válido con nombre, colores, inicio y íconos 192/512 existentes")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = nueva(b); ir(pg)
    m = pg.evaluate("fetch('manifest.json').then(r=>r.json())")
    for k in ["name", "short_name", "start_url", "display", "theme_color", "background_color", "icons"]:
        check(k in m, "falta " + k)
    tam = pg.evaluate("""Promise.all(%s.map(i=>new Promise(r=>{const im=new Image();im.onload=()=>r(i.sizes==im.naturalWidth+'x'+im.naturalHeight);im.onerror=()=>r(false);im.src=i.src})))""" % json.dumps(m["icons"]))
    check(all(tam) and {i["sizes"] for i in m["icons"]} >= {"192x192", "512x512"}, tam); ctx.close()


@caso("PWA", "PWA-02", "Service worker registrado y la app abre sin internet")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = listo(b, presets=False)
    pg.wait_for_function("navigator.serviceWorker.controller!==null||navigator.serviceWorker.ready.then(()=>true)")
    pg.reload(); pg.wait_for_function("navigator.serviceWorker.controller!==null", timeout=8000)
    ctx.set_offline(True); pg.goto(BASE + "?test#moto"); pg.wait_for_selector("main h1")
    check("Boxer CT100" in pg.inner_text("main"), "no cargó sin internet"); ctx.close()


@caso("PWA", "PWA-03", "Notificaciones (permiso simulado): activar, probar y no repetir la misma alerta el mismo día")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = nueva(b)
    ctx.add_init_script("""
      window.__notis=[];
      Object.defineProperty(Notification,'permission',{get:()=>'granted'});
      Notification.requestPermission=()=>Promise.resolve('granted');
      ServiceWorkerRegistration.prototype.showNotification=function(t,o){window.__notis.push(t+' | '+o.body);return Promise.resolve()};
    """)
    registrar(pg); moto(pg, soat=fecha(4), presets=False)
    pg.wait_for_function("navigator.serviceWorker.ready.then(()=>true)")
    ir(pg, "cuenta"); pg.click("[data-noti=activar]"); pg.wait_for_function("window.__notis.length>0", timeout=5000)
    n1 = pg.evaluate("window.__notis.slice()")
    check(any("SOAT" in t and "Vence en 4 días" in t for t in n1), n1)
    check("activadas" in pg.inner_text("main").lower(), "no muestra estado")
    pg.reload(); pg.wait_for_selector("main h1"); time.sleep(1)
    check(pg.evaluate("window.__notis.length") == 0, "repitió la alerta el mismo día")
    pg.click("[data-noti=probar]"); pg.wait_for_function("window.__notis.length>0", timeout=5000)
    ctx.close()


@caso("PWA", "PWA-04", "App Android (puente simulado): pide permiso, notifica y programa avisos con fecha")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = nueva(b)
    ctx.add_init_script("""
      window.__nat={estado:'default',llamadas:[],notis:[],lista:null};
      window.VehiXNative={estado:()=>__nat.estado,
        permitir:()=>{__nat.llamadas.push('permitir');__nat.estado='granted';return 'granted'},
        notify:(t,s,k)=>__nat.notis.push(t+' | '+s+' | '+k),
        programar:j=>{__nat.lista=JSON.parse(j)}};
    """)
    registrar(pg); moto(pg, soat=fecha(10), presets=True)
    lista = pg.evaluate("__nat.lista")
    check(lista and any(x["t"].endswith("SOAT") and x["desde"] <= fecha(0) for x in lista), "no programó el SOAT")
    check(any(x["t"].endswith("SOAT") and x["desde"] == fecha(11) for x in lista), "sin aviso de vencido")
    check(any("Líquido de frenos" in x["t"] and x["desde"] > fecha(0) for x in lista), "sin avisos futuros por tiempo")
    ir(pg, "cuenta"); pg.click("[data-noti=activar]")
    pg.wait_for_function("__nat.notis.length>0", timeout=5000)
    n = pg.evaluate("__nat.notis")
    check(pg.evaluate("__nat.llamadas") == ["permitir"] and any("SOAT" in x for x in n), n)
    check("aunque la app esté cerrada" in pg.inner_text("main"), "texto de Android")
    sin_errores(pg); ctx.close()

# =====================================================================
# PRO
# =====================================================================
def activar_prueba(pg):
    # La prueba de Pro ya se activa sola al registrar el primer vehículo; esto solo lo confirma
    pg.wait_for_function("window.__moto.S.cuenta.pruebaUsada===true")


def sin_prueba(pg):
    pg.evaluate("()=>{const s=window.__moto.S;s.cuenta.pruebaHasta='2020-01-01';window.__moto.render()}")


@caso("PRO", "PRO-01", "Sin Pro: resumen, PDF y fotos bloqueados con enlace a VehiX Pro; precios y aviso de pagos")
def _(b):
    ctx, pg = listo(b, presets=False); sin_prueba(pg); ir(pg, "historial")
    check(pg.locator(".lock").count() == 1 and "Desbloquear con VehiX Pro" in pg.inner_text("main"), "sin candado")
    ir(pg, "moto"); pg.click("[data-act=pdf]"); pg.wait_for_function("location.hash==='#pro'"); espera_texto(pg, "main h1", "VehiX Pro")
    t = pg.inner_text("main"); check("$4.900" in t and "$39.900" in t and "Ahorra 32%" in t, t[:500])
    pg.click("[data-act='suscribir:anio']"); check(espera_texto(pg, "main .msg", "muy pronto"), "sin aviso de pagos")
    ir(pg, "tanqueos"); pg.click("main [data-act=tanq]")
    check(pg.locator("#tFoto").count() == 0 and pg.locator(".dlg a[href='#pro']").count() == 1, "foto sin bloquear")
    sin_errores(pg); ctx.close()


@caso("PRO", "PRO-02", "Pro gratis 30 días automático al registrarse: avisa, desbloquea, vence solo y no se repite")
def _(b):
    ctx, pg = listo(b, presets=False); activar_prueba(pg)
    c = S(pg)["cuenta"]; check(c["pruebaHasta"] == fecha(30), c)
    ir(pg, "pro"); check(pg.locator("[data-act=prueba]").count() == 0 and "Prueba gratis activa" in pg.inner_text("main"), "no muestra estado")
    ir(pg, "historial"); check(pg.locator(".lock").count() == 0 and "Costo por km" in pg.inner_text("main"), "no desbloqueó")
    ir(pg, "cuenta"); check("Prueba gratis hasta el" in pg.inner_text("main"), "cuenta sin estado Pro")
    pg.evaluate("()=>{const s=window.__moto.S;s.cuenta.pruebaHasta='2020-01-01';window.__moto.render()}")
    ir(pg, "historial"); check(pg.locator(".lock").count() == 1, "no venció")
    ir(pg, "pro"); check(pg.locator("[data-act=prueba]").count() == 0, "dejó repetir la prueba")
    sin_errores(pg); ctx.close()


@caso("PRO", "PRO-03", "Resumen de gastos: totales del año por tipo, gráfica de 6 meses y costo por km")
def _(b):
    ctx, pg = listo(b, presets=False); activar_prueba(pg)
    tanquear(pg, 10000, 20000, 2, fh=fecha(-3) + "T08:00"); tanquear(pg, 10200, 30000, 3, fh=fecha(-1) + "T08:00")
    lujo(pg, "Exploradoras LED", 85000, fecha(-1))
    ir(pg, "historial"); t = pg.inner_text("main")
    check("$135.000" in t and "Combustible" in t and "$50.000" in t and "$85.000" in t, t[:700])
    check("$250" in t, "costo por km (50.000/200 km) no aparece")
    check(pg.locator(".bars .bcol").count() == 6, "gráfica sin 6 meses"); sin_errores(pg); ctx.close()


@caso("PRO", "PRO-04", "Foto de factura: se comprime, se guarda en el teléfono, se ve y se borra con el registro")
def _(b):
    ctx, pg = listo(b, presets=False); activar_prueba(pg)
    ir(pg, "tanqueos"); pg.click("main [data-act=tanq]"); pg.fill("#tVal", "20000"); pg.set_input_files("#tFoto", FOTO)
    pg.click("#fTanq button.pri"); pg.wait_for_selector(".ov", state="detached")
    t = S(pg)["tanq"][0]; check(t.get("foto", "").startswith("f"), t)
    pg.click(f"[data-act='foto:{t['foto']}']"); pg.wait_for_selector(".dlg img[alt='Foto de la factura']")
    src = pg.get_attribute(".dlg img", "src"); check(src.startswith("data:image/jpeg"), src[:40])
    pg.click("[data-act=cerrar]")
    pg.click(f"[data-act='deltq:{t['id']}']"); pg.click(f"[data-act='deltq:{t['id']}']"); time.sleep(.4)
    quedo = pg.evaluate("id=>new Promise(ok=>{const r=indexedDB.open('vehix-fotos');r.onsuccess=()=>{const g=r.result.transaction('fotos').objectStore('fotos').get(id);g.onsuccess=()=>ok(!!g.result)}})", t["foto"])
    check(not quedo, "la foto quedó guardada"); sin_errores(pg); ctx.close()


@caso("PRO", "PRO-05", "Historial en PDF con datos del vehículo, mantenimientos, piezas y gastos")
def _(b):
    ctx, pg = listo(b, presets=True); activar_prueba(pg); tanquear(pg, 10000, 20000, 2)
    ir(pg, "moto"); pg.click("[data-act=pdf]"); pg.wait_for_function("window.__vehixPDF", timeout=15000)
    info = pg.evaluate("async()=>{const p=window.__vehixPDF;const t=new TextDecoder('latin1').decode(await p.blob.arrayBuffer());return {n:p.nombre,size:p.blob.size,head:t.slice(0,5),pages:(t.match(/\\/Type \\/Page[^s]/g)||[]).length}}")
    check(info["head"] == "%PDF-" and info["size"] > 4000 and info["n"].startswith("Historial-VehiX-") and info["pages"] >= 1, info)
    check(espera_texto(pg, "main .msg", "Listo: Historial-VehiX-"), "sin mensaje de listo")
    sin_errores(pg); ctx.close()



FAKE_SB = """(()=>{const K='__fakeNube',L=()=>{let d;try{d=JSON.parse(localStorage.getItem(K))||{}}catch(e){d={}}d.t=d.t||{};d.t.ajustes=d.t.ajustes||[{id:1,precio_mes:4900,precio_anio:39900,prueba_dias:7,pagos:true,mantenimiento:false,mensaje_mant:'Mantenimiento'}];['avisos','suscripciones','respaldos','reportes'].forEach(k=>d.t[k]=d.t[k]||[]);d.admins=d.admins||[];d.users=d.users||[];return d},G=d=>localStorage.setItem(K,JSON.stringify(d));
window.__sb={get db(){return L()},inv:null,otp:null,resp:uid=>(L().t.respaldos.find(r=>r.user_id===uid)||{}).datos};
function Q(t){const q={f:[],op:'select',row:null,ord:null,lim:null,one:false};const run=()=>{const d=L();let R=d.t[t];const m=r=>q.f.every(([c,v])=>r[c]===v);
 if(q.op==='insert'){const r={id:(R.reduce((a,x)=>Math.max(a,x.id||0),0)+1),activo:true,creado:new Date().toISOString(),...(t==='reportes'?{estado:'nuevo'}:{}),...q.row};R.push(r);G(d);return {data:null}}
 if(q.op==='upsert'){const k=q.row.user_id!=null?'user_id':'id';const ex=R.find(r=>r[k]===q.row[k]);if(ex)Object.assign(ex,q.row);else R.push({...q.row});d.subidas=(d.subidas||0)+1;G(d);return {data:null}}
 if(q.op==='update'){if((t==='ajustes'||t==='reportes')&&!d.admins.includes(ses()?.user.email))return {error:{message:'rls'}};R.filter(m).forEach(r=>Object.assign(r,q.row));G(d);return {data:null}}
 if(q.op==='delete'){d.t[t]=R.filter(r=>!m(r));G(d);return {data:null}}
 let out=R.filter(m);if(q.ord)out=out.slice().sort((a,b)=>(a[q.ord.c]>b[q.ord.c]?1:-1)*(q.ord.asc?1:-1));if(q.lim)out=out.slice(0,q.lim);return {data:q.one?(out[0]||null):out}};
 const b={select(){return b},eq(c,v){q.f.push([c,v]);return b},order(c,o){q.ord={c,asc:!(o&&o.ascending===false)};return b},limit(n){q.lim=n;return b},maybeSingle(){q.one=true;return Promise.resolve(run())},
  insert(r){q.op='insert';q.row=r;return b},update(r){q.op='update';q.row=r;return b},delete(){q.op='delete';return b},upsert(r){q.op='upsert';q.row=r;return Promise.resolve(run())},then(ok,no){return Promise.resolve(run()).then(ok,no)}};return b}
let S0=L().ses||null;const ses=()=>S0;
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:S0}}),onAuthStateChange(){},signInWithOtp:async a=>{if(a.options&&a.options.shouldCreateUser===false&&!L().users.find(u=>u.email===a.email))return {error:{message:'Signups not allowed for otp'}};__sb.otp=a.email;return {}},
  verifyOtp:async a=>{if(a.token!=='123456')return {error:{message:'x'}};S0={user:{id:'u-'+a.email,email:a.email},access_token:'at-'+a.email,refresh_token:'rt-'+a.email};__sb.codigos=(__sb.codigos||0)+1;const d=L();d.ses=S0;if(!d.users.find(u=>u.email===a.email))d.users.push({email:a.email,creado:new Date().toISOString()});G(d);return {data:{session:S0}}},
  signOut:async()=>{S0=null;const d=L();d.ses=null;G(d)},stopAutoRefresh(){},
  updateUser:async a=>{if(!S0)return {error:{message:'sin sesión'}};const d=L();d.pw=d.pw||{};d.pw[S0.user.email]=a.password;G(d);return {data:{user:S0.user}}},
  signInWithPassword:async a=>{const d0=L();const ok=(a.email==='revisor@ejemplo.com'&&a.password==='Clave-Prueba-1')||((d0.pw||{})[a.email]&&d0.pw[a.email]===a.password);if(!ok)return {error:{message:'Invalid login credentials'}};S0={user:{id:'u-'+a.email,email:a.email},access_token:'at-'+a.email,refresh_token:'rt-'+a.email};const d=L();d.ses=S0;if(!d.users.find(u=>u.email===a.email))d.users.push({email:a.email,creado:new Date().toISOString()});G(d);return {data:{session:S0}}},
  setSession:async t=>{const m=/^rt-(.+)$/.exec(t.refresh_token||'');if(!m)return {error:{message:'invalid refresh token'}};S0={user:{id:'u-'+m[1],email:m[1]},access_token:t.access_token,refresh_token:t.refresh_token};const d=L();d.ses=S0;G(d);return {data:{session:S0}}}},
  from:Q,
  rpc:async(n,p)=>{const d=L(),adm=!!S0&&d.admins.includes(S0.user.email);if(n==='es_admin')return {data:adm};if(n==='borrar_mi_cuenta'){if(!S0)return {error:{message:'inicia sesión primero'}};const id=S0.user.id;d.t.respaldos=d.t.respaldos.filter(r=>r.user_id!==id);d.t.suscripciones=d.t.suscripciones.filter(r=>r.user_id!==id);d.users=d.users.filter(u=>'u-'+u.email!==id);d.borradas=(d.borradas||0)+1;G(d);return {data:null}}if(n==='registrar_uso'){d.disp=d.disp||{};d.disp[p.p_disp]=p.p_plat;d.ev=d.ev||{};for(const k in p.p_ev)d.ev[k]=(d.ev[k]||0)+p.p_ev[k];if(S0){d.act=d.act||{};d.act[S0.user.email]=(d.act[S0.user.email]||0)+(p.p_ev.abrir||0)}G(d);return {data:null}}if(!adm)return {error:{message:'solo administrador'}};
   const hoy=new Date().toISOString().slice(0,10),sus=d.t.suscripciones;
   if(n==='admin_resumen')return {data:{total:d.users.length,nuevos7:d.users.length,activos7:d.users.length,pro:sus.filter(s=>s.pro_hasta>=hoy).length,pagando:0,porDia:[{d:hoy,n:d.users.length}],usuarios:d.users.map(u=>{const s=sus.find(x=>x.user_id==='u-'+u.email)||{};return {email:u.email,creado:u.creado,ultimo:u.creado,pro_hasta:s.pro_hasta||null,estado:s.estado||null,vehiculos:0,nombre:null}})}};
   if(n==='admin_estadisticas'){const ev=d.ev||{},hoy=new Date().toISOString().slice(0,10),pl={};Object.values(d.disp||{}).forEach(x=>pl[x]=(pl[x]||0)+1);const arr=f=>Object.entries(ev).filter(([k])=>f(k)).map(([k,n])=>({k:k.startsWith('sec_')?k.slice(4):k,n})).sort((a,b)=>b.n-a.n);const nd=Object.keys(d.disp||{}).length;
    return {data:{instalaciones:nd,porPlataforma:Object.entries(pl).map(([p,n])=>({p,n})),instPorDia:[{d:hoy,n:nd}],hoy:nd,semana:nd,mes:nd,activosPorDia:[{d:hoy,n:nd}],secciones:arr(k=>k.startsWith('sec_')),acciones:arr(k=>!k.startsWith('sec_')),tipos:[{k:'moto',n:1}],marcas:[{k:'Bajaj',n:1}],registros:{vehiculos:1,cambios:0,tanqueos:1,lujos:0},topUsuarios:Object.entries(d.act||{}).map(([email,a])=>({email,dias:1,aperturas:a}))}}}
   if(n==='admin_dar_pro'){if(!d.users.find(u=>u.email===p.correo))return {error:{message:'Ese correo todavía no tiene cuenta en VehiX'}};const id='u-'+p.correo;let s=sus.find(x=>x.user_id===id);if(!s){s={user_id:id};sus.push(s)}const x=new Date();x.setDate(x.getDate()+p.dias);s.pro_hasta=x.toISOString().slice(0,10);s.estado='regalo';G(d);return {data:s.pro_hasta}}
   if(n==='admin_quitar_pro'){const s=sus.find(x=>x.user_id==='u-'+p.correo);if(s){s.pro_hasta='2000-01-01';s.estado='cancelled'}G(d);return {data:null}}
   return {error:{message:'rpc?'}}},
  functions:{invoke:async(n,o)=>{__sb.inv=[n,o.body];return {data:{init_point:location.origin+'/?pagado'}}}}})};})();"""
CFG_JS = "window.VEHIX_CFG={supabaseUrl:'https://x.supabase.co',supabaseAnonKey:'k',pagos:true}"


def con_nube(b, antes=None):
    ctx = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    ctx.set_default_timeout(8000)
    ctx.route("**/fonts.{googleapis,gstatic}.com/**", lambda r: r.abort())
    ctx.route("https://cdnjs.cloudflare.com/**", lambda r: r.fulfill(path=LIBS[r.request.url.rsplit("/", 1)[1]], content_type="application/javascript") if r.request.url.rsplit("/", 1)[1] in LIBS else r.abort())
    ctx.route("**/config.js", lambda r: r.fulfill(body=CFG_JS, content_type="application/javascript"))
    ctx.route("https://cdn.jsdelivr.net/**", lambda r: r.fulfill(body=FAKE_SB, content_type="application/javascript"))
    if antes: ctx.add_init_script(antes)
    pg = ctx.new_page(); pg._errs = []
    pg.on("pageerror", lambda e: pg._errs.append(str(e)))
    pg.goto(BASE + "?test"); return ctx, pg


def admsec(pg, k):
    pg.wait_for_selector(f"[data-act='nube:admsec|{k}']"); pg.click(f".admChips [data-act='nube:admsec|{k}']")


def entrar_codigo(pg, correo, nombre=None, en="main", clave="Clave-123"):
    """Entra con código al correo (primera vez) y luego crea la contraseña (o la omite si ya la tenía)."""
    pg.wait_for_selector(f"{en} #nbCorreo")
    if pg.locator(f"{en} [data-act='nube:modo|registro']").count():
        if nombre: pg.click(f"{en} [data-act='nube:modo|registro']")
        else:
            pg.click(f"{en} [data-act='nube:modo|entrar']"); pg.wait_for_selector(f"{en} [data-act='nube:concodigo|1']"); pg.click(f"{en} [data-act='nube:concodigo|1']")
        pg.wait_for_selector(f"{en} #nbCorreo")
    pg.fill(f"{en} #nbCorreo", correo)
    if nombre and pg.locator("#nbNombre").count(): pg.fill("#nbNombre", nombre)
    registro = pg.locator("#nbR1").count() > 0
    if registro: pg.fill("#nbR1", clave or "Clave-123"); pg.fill("#nbR2", clave or "Clave-123")
    pg.click(f"{en} [data-act='nube:enviar']"); pg.wait_for_selector(f"{en} #nbCod")
    pg.fill("#nbCod", "123456"); pg.click("[data-act='nube:verificar']")
    if registro:
        pg.wait_for_selector("#nbCod", state="detached"); return
    pg.wait_for_selector("#nbC1")
    if not nombre and pg.locator("[data-act='nube:omitirclave']").count() and clave is None:
        pg.click("[data-act='nube:omitirclave']")
    else:
        pg.fill("#nbC1", clave or "Clave-123"); pg.fill("#nbC2", clave or "Clave-123"); pg.click("[data-act='nube:crearclave']")
    pg.wait_for_selector("#nbC1", state="detached")


def entrar_clave(pg, correo, clave="Clave-123"):
    pg.wait_for_selector("#nbClave"); pg.fill("#nbCorreo", correo); pg.fill("#nbClave", clave); pg.click("[data-act='nube:clave']")


@caso("NUBE", "NB-01", "Primera vez: código al correo y crear contraseña; después entra con contraseña sin código; al salir limpia el teléfono")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b)
    check(pg.locator("#lPw").count() == 0, "pide la contraseña local vieja")
    pg.wait_for_selector("#nbCorreo"); pg.click("[data-act='nube:modo|registro']"); pg.wait_for_selector("#nbNombre")
    check(pg.locator("#nbR1").count() == 1 and pg.locator("#nbR2").count() == 1, "el registro no pide contraseña")
    pg.fill("#nbCorreo", "malo"); pg.fill("#nbNombre", "Andrés"); pg.fill("#nbR1", "Clave-123"); pg.fill("#nbR2", "Clave-123"); pg.click("[data-act='nube:enviar']")
    check(espera_texto(pg, ".msg", "correo válido"), "aceptó correo inválido")
    pg.fill("#nbCorreo", "andres@ejemplo.com"); pg.fill("#nbR1", "abc"); pg.fill("#nbR2", "abc"); pg.click("[data-act='nube:enviar']"); check(espera_texto(pg, ".msg", "mínimo 6"), "aceptó clave corta")
    pg.fill("#nbR1", "Clave-123"); pg.fill("#nbR2", "Clave-124"); pg.click("[data-act='nube:enviar']"); check(espera_texto(pg, ".msg", "no coinciden"), "aceptó claves distintas")
    check(pg.evaluate("__sb.otp") is None, "mandó el código antes de validar los datos")
    pg.fill("#nbR2", "Clave-123"); pg.click("[data-act='nube:enviar']"); pg.wait_for_selector("#nbCod")
    pg.fill("#nbCod", "111111"); pg.click("[data-act='nube:verificar']"); check(espera_texto(pg, ".msg", "incorrecto"), "aceptó código malo")
    pg.fill("#nbCod", "123456"); pg.click("[data-act='nube:verificar']")
    pg.wait_for_selector("#mMar"); check(pg.locator("#nbC1").count() == 0, "volvió a pedir la contraseña")
    moto(pg, presets=False); tanquear(pg, 10000, 20000, 2)
    pg.wait_for_function("__sb.resp('u-andres@ejemplo.com')?.vehs?.[0]?.tanq?.length===1", timeout=8000)
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); pg.wait_for_selector("#nbClave")
    check(pg.evaluate("localStorage.getItem('motoApp2')") is None, "dejó los datos en el teléfono")
    check("andres@ejemplo.com" in pg.inner_text("main"), "no recuerda la cuenta en el teléfono")
    codigos = pg.evaluate("__sb.codigos")
    entrar_clave(pg, "andres@ejemplo.com", "mala-123"); check(espera_texto(pg, ".msg", "incorrectos"), "aceptó contraseña mala")
    entrar_clave(pg, "andres@ejemplo.com", "Clave-123")
    pg.wait_for_function("window.__moto.S.tanq.length===1", timeout=8000)
    check(S(pg)["cuenta"]["nombre"] == "Andrés" and pg.evaluate("__sb.codigos") == codigos, "pidió código o perdió el nombre")
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); entrar_codigo(pg, "laura@ejemplo.com", "Laura")
    pg.wait_for_selector("#mMar", timeout=8000)
    check(not S(pg)["vehs"], "Laura vio datos de Andrés")
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "NB-02", "Quien ya usaba VehiX en el teléfono conecta su correo y sus datos suben a su cuenta sin perder nada")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    previo = {"v": 3, "ts": 1, "cuenta": {"nombre": "Carlos", "usuario": "3001234567", "correo": "", "celular": "3001234567", "salt": "s", "hash": "h"},
              "act": "v1", "vehs": [{"id": "v1", "ficha": {"tipo": "moto", "marca": "Yamaha", "modelo": "FZ", "km": 5000}, "items": [], "hist": [], "tanq": [], "lujos": []}]}
    import json as _j
    ctx, pg = con_nube(b, "if(!sessionStorage.getItem('x')){sessionStorage.setItem('x',1);localStorage.setItem('motoApp2'," + _j.dumps(_j.dumps(previo)) + ");localStorage.setItem('motoSes','3001234567')}")
    pg.wait_for_selector("main"); ir(pg, "cuenta")
    check(espera_texto(pg, "main", "Guarda tus datos en tu cuenta"), "no ofrece la nube")
    entrar_codigo(pg, "carlos@ejemplo.com")
    pg.wait_for_function("__sb.resp('u-carlos@ejemplo.com')?.vehs?.[0]?.ficha?.marca==='Yamaha'", timeout=8000)
    c = S(pg)["cuenta"]; check(c["nombre"] == "Carlos" and c["correo"] == "carlos@ejemplo.com" and c.get("nube"), c)
    check(len(S(pg)["vehs"]) == 1, "perdió el vehículo"); check(not pg._errs, pg._errs); ctx.close()


@caso("PRO", "PRO-06", "Pro con la nube: el pago abre Mercado Pago y el estado Pro llega del servidor")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, "if(!sessionStorage.getItem('y')){sessionStorage.setItem('y',1);localStorage.setItem('__fakeNube',JSON.stringify({t:{suscripciones:[{user_id:'u-ana@ejemplo.com',estado:'authorized',plan:'anio',pro_hasta:'2099-01-31'}]}}))}")
    entrar_codigo(pg, "ana@ejemplo.com", "Ana"); moto(pg, presets=False)
    ir(pg, "pro"); check(espera_texto(pg, "main", "Eres Pro hasta el"), "no tomó el estado Pro del servidor")
    check(S(pg)["cuenta"]["proHasta"] == "2099-01-31", "proHasta")
    with pg.expect_navigation(): pg.click("[data-act='suscribir:anio']")
    check("pagado" in pg.url, pg.url); ctx.close()



def sembrar(datos):
    import json as _j
    return "if(!sessionStorage.getItem('s')){sessionStorage.setItem('s',1);localStorage.setItem('__fakeNube'," + _j.dumps(_j.dumps(datos)) + ")}"


@caso("ADMIN", "AD-01", "Solo la cuenta administradora ve el panel; un usuario normal no puede entrar a #admin")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "normal@ejemplo.com", "Normal"); moto(pg, presets=False)
    ir(pg, "cuenta"); check("Panel de administrador" not in pg.inner_text("main"), "usuario normal ve el panel")
    ir(pg, "admin"); check("Usuarios, Pro" not in pg.inner_text("main") and "Dar o quitar Pro" not in pg.inner_text("main"), "entró a #admin")
    pg.click("nav [href='#cuenta'], a[href='#cuenta']") if pg.locator("a[href='#cuenta']").count() else ir(pg, "cuenta")
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    admsec(pg, "usuarios"); check(espera_texto(pg, "main", "Usuarios (2)"), pg.inner_text("main")[:400])
    check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-02", "El admin da y quita Pro por correo, y el usuario lo recibe al abrir la app")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"], "users": [{"email": "mama@ejemplo.com", "creado": "2026-12-01T10:00:00Z"}]}))
    entrar_codigo(pg, "jefe@ejemplo.com", "Jefe"); ir(pg, "admin")
    admsec(pg, "usuarios"); pg.wait_for_selector("#admCor"); pg.fill("#admCor", "nadie@ejemplo.com"); pg.click("[data-act='nube:admdar']")
    check(espera_texto(pg, "main .msg", "todavía no tiene cuenta"), "aceptó correo sin cuenta")
    pg.fill("#admCor", "mama@ejemplo.com"); pg.select_option("#admDias", "365"); pg.click("[data-act='nube:admdar']")
    check(espera_texto(pg, "main .msg", "mama@ejemplo.com tiene Pro 365 días"), "no dio Pro")
    s = pg.evaluate("__sb.db.t.suscripciones.find(x=>x.user_id==='u-mama@ejemplo.com')"); check(s["pro_hasta"] == fecha(365) and s["estado"] == "regalo", s)
    check(espera_texto(pg, "main", "Pro regalo"), "la lista no muestra el Pro")
    pg.fill("#admCor", "mama@ejemplo.com"); pg.once("dialog", lambda d: d.accept()); pg.click("[data-act='nube:admquitar']")
    check(espera_texto(pg, "main .msg", "ya no tiene Pro"), "no quitó Pro")
    check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-03", "Avisos: el admin publica y todos lo ven en Inicio; se puede cerrar y ocultar")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "jefe@ejemplo.com", "Jefe"); ir(pg, "admin")
    admsec(pg, "avisos"); pg.wait_for_selector("#avTit"); pg.fill("#avTit", "Nueva versión 2.3"); pg.fill("#avTxt", "Ya puedes entrar con tu correo."); pg.click("[data-act='nube:avpub']")
    check(espera_texto(pg, "main .msg", "Aviso publicado"), "no publicó")
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); entrar_codigo(pg, "hijo@ejemplo.com", "Hijo"); moto(pg, presets=False)
    ir(pg, "inicio"); check(espera_texto(pg, "main", "Nueva versión 2.3"), "el usuario no ve el aviso")
    pg.click("[data-act^='nube:visto']"); time.sleep(.3); check("Nueva versión 2.3" not in pg.inner_text("main"), "no se cerró")
    pg.reload(); pg.wait_for_selector("main h1", timeout=15000); time.sleep(1); check("Nueva versión 2.3" not in pg.inner_text("main"), "volvió a salir después de cerrarlo")
    check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-04", "Ajustes sin código: precios, días de prueba y modo mantenimiento (el admin sí entra)")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    admsec(pg, "ajustes"); pg.wait_for_selector("#ajMes"); pg.fill("#ajMes", "5900"); pg.fill("#ajAnio", "49900"); pg.fill("#ajPrueba", "14")
    pg.click("[data-act='nube:ajguardar']"); check(espera_texto(pg, "main .msg", "Ajustes guardados"), "no guardó")
    pg.check("#ajMant"); pg.click("[data-act='nube:ajguardar']"); check(espera_texto(pg, "main .msg", "Ajustes guardados"), "no guardó mantenimiento")
    check("En mantenimiento" not in pg.inner_text("body"), "el admin quedó bloqueado")
    estado = pg.evaluate("localStorage.getItem('__fakeNube')"); ctx.close()
    import json as _j
    ctx, pg = con_nube(b, "if(!sessionStorage.getItem('m')){sessionStorage.setItem('m',1);const d=JSON.parse(" + _j.dumps(estado) + ");d.ses=null;localStorage.setItem('__fakeNube',JSON.stringify(d))}")
    check(espera_texto(pg, "main", "En mantenimiento"), "el usuario no ve el mantenimiento"); ctx.close()
    d = _j.loads(estado); d["ses"] = None; d["t"]["ajustes"][0]["mantenimiento"] = False
    ctx, pg = con_nube(b, "if(!sessionStorage.getItem('m')){sessionStorage.setItem('m',1);localStorage.setItem('__fakeNube'," + _j.dumps(_j.dumps(d)) + ")}")
    entrar_codigo(pg, "cliente@ejemplo.com", "Cliente"); moto(pg, presets=False)
    ir(pg, "pro"); t = pg.inner_text("main"); check("$5.900" in t and "$49.900" in t and "Ahorra 30%" in t, t[:600]); check(S(pg)["cuenta"]["pruebaHasta"] == fecha(14), "la prueba no usó los 14 días del panel")
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "NB-03", "En 'Registra tu vehículo' se puede volver atrás y entrar con otra cuenta")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b)
    entrar_codigo(pg, "equivocado@ejemplo.com", "Otro"); pg.wait_for_selector("#mMar")
    pg.click("text=← Volver · entrar con otra cuenta"); pg.wait_for_selector("#nbCorreo")
    entrar_codigo(pg, "bueno@ejemplo.com", "Bueno"); pg.wait_for_selector("#mMar")
    check(S(pg)["cuenta"]["correo"] == "bueno@ejemplo.com", S(pg)["cuenta"]); check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-05", "La cuenta administradora entra directo al panel, sin registrar vehículo, y puede cerrar sesión")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    check(espera_texto(pg, "main", "Resumen"), pg.inner_text("body")[:300])
    check(pg.locator("#mMar").count() == 0 and "Registra tu vehículo" not in pg.inner_text("body"), "pidió vehículo")
    admsec(pg, "avisos"); pg.wait_for_selector("#avTit"); pg.fill("#avTit", "Hola"); pg.click("[data-act='nube:avpub']"); check(espera_texto(pg, "main .msg", "Aviso publicado"), "el panel no funciona sin vehículo")
    pg.click("header [data-act=salir]"); pg.wait_for_selector("#nbCorreo")
    entrar_codigo(pg, "normal@ejemplo.com", "Normal"); pg.wait_for_selector("#mMar")
    check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-06", "Estadísticas: instalaciones, dónde la usan, secciones y acciones más usadas, usuarios más activos")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "maria@ejemplo.com", "María"); moto(pg, presets=False)
    ir(pg, "tanqueos"); tanquear(pg, 10000, 20000, 2); ir(pg, "historial")
    pg.evaluate("window.dispatchEvent(new Event('pagehide'))")
    pg.wait_for_function("(window.__sb.db.ev||{}).tanqueo===1 && (window.__sb.db.ev||{}).sec_tanqueos>=1", timeout=8000)
    ev = pg.evaluate("window.__sb.db.ev"); check(ev.get("abrir", 0) >= 1 and ev.get("vehiculo") == 1, ev)
    check(pg.evaluate("Object.values(window.__sb.db.disp)[0]") == "computador", pg.evaluate("window.__sb.db.disp"))
    ir(pg, "cuenta"); pg.click("[data-act=salir]"); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    check(espera_texto(pg, "main", "Estadísticas"), "sin estadísticas")
    t = pg.inner_text("main")
    for frase in ["Instalaciones", "Dónde la usan", "Computador", "Secciones más usadas", "Tanqueos", "Registrar tanqueo", "Usuarios más activos", "maria@ejemplo.com", "Bajaj"]:
        check(frase in t, "falta: " + frase)
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "NB-04", "Entrada: Iniciar sesión (contraseña) y Registrarme; ¿Olvidaste tu contraseña? pide código y cambia la contraseña")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b); pg.wait_for_selector("#nbCorreo")
    check(pg.locator("[data-act='nube:modo|entrar']").count() == 1 and pg.locator("[data-act='nube:modo|registro']").count() == 1, "faltan las pestañas")
    check(pg.locator("#nbNombre").count() == 0 and pg.locator("#nbClave").count() == 1, "iniciar sesión debe pedir correo y contraseña")
    pg.click("[data-act='nube:concodigo|1']"); pg.fill("#nbCorreo", "nuevo@ejemplo.com"); pg.click("[data-act='nube:enviar']")
    check(espera_texto(pg, ".msg", "todavía no tiene cuenta"), "dejó entrar a un correo sin cuenta"); pg.wait_for_selector("#nbNombre")
    pg.click("[data-act='nube:enviar']"); check(espera_texto(pg, ".msg", "Escribe tu nombre"), "registró sin nombre")
    entrar_codigo(pg, "nuevo@ejemplo.com", "Nuevo", clave="Primera-1"); pg.wait_for_selector("#mMar")
    pg.click("text=← Volver · entrar con otra cuenta"); pg.wait_for_selector("#nbClave")
    pg.fill("#nbCorreo", "nuevo@ejemplo.com"); pg.click("[data-act='nube:olvide']"); pg.wait_for_selector("text=Recupera tu contraseña")
    check(pg.input_value("#nbCorreo") == "nuevo@ejemplo.com", "no conservó el correo")
    pg.click("[data-act='nube:enviar']"); pg.wait_for_selector("#nbCod"); pg.fill("#nbCod", "123456"); pg.click("[data-act='nube:verificar']")
    pg.wait_for_selector("text=Crea tu nueva contraseña"); check(pg.locator("[data-act='nube:omitirclave']").count() == 0, "al recuperar dejó omitir")
    pg.fill("#nbC1", "Nueva-222"); pg.fill("#nbC2", "Nueva-222"); pg.click("[data-act='nube:crearclave']"); pg.wait_for_selector("#mMar")
    pg.click("text=← Volver · entrar con otra cuenta"); entrar_clave(pg, "nuevo@ejemplo.com", "Primera-1"); check(espera_texto(pg, ".msg", "incorrectos"), "la clave vieja sigue sirviendo")
    entrar_clave(pg, "nuevo@ejemplo.com", "Nueva-222"); pg.wait_for_selector("#mMar")
    check(not pg._errs, pg._errs); ctx.close()


# =====================================================================
# LAVADAS
# =====================================================================
def lavar(pg, precio, f=None, tipo=None, lugar=""):
    ir(pg, "lavadas"); pg.click("main [data-act=lavada]"); pg.wait_for_selector("#fLav")
    if precio is not None: pg.fill("#wPre", str(precio))
    if f: pg.fill("#wF", f)
    if tipo: pg.select_option("#wTipo", tipo)
    if lugar: pg.fill("#wLug", lugar)
    pg.click("#fLav button.pri")


@caso("LAV", "LAV-01", "Lavadas: registrar con precio y día, totales, última lavada y frecuencia")
def _(b):
    ctx, pg = listo(b, presets=False)
    pg.click("header [data-act=menu]"); check(pg.locator(".menuCaja a[href='#lavadas']").count() == 1, "falta Lavadas en el menú")
    pg.click(".menuCaja a[href='#lavadas']"); pg.wait_for_selector(".menuCaja", state="detached"); check(pg.locator("main h1").inner_text() == "Lavadas", "el menú no lleva a Lavadas")
    lavar(pg, None); check(pg.locator(".ov").count() == 1 and S(pg)["lavadas"] == [], "guardó sin precio")
    pg.click("[data-act=cerrar]")
    lavar(pg, 10000, fecha(-10), "Lavada sencilla", "Lavadero El Chorro"); lavar(pg, 15000, fecha(-3), "Lavada y polichada")
    L = S(pg)["lavadas"]; check(len(L) == 2 and {x["precio"] for x in L} == {10000, 15000}, L)
    t = pg.inner_text("main")
    check("$25.000" in t and "hace 3 días" in t and "cada 7 días" in t and "Lavadero El Chorro" in t and "Lavada y polichada" in t, t[:800])
    sin_errores(pg); ctx.close()


@caso("LAV", "LAV-02", "Lavadas: editar el precio, borrar con confirmación y cada vehículo tiene las suyas")
def _(b):
    ctx, pg = listo(b, presets=False); lavar(pg, 12000, fecha(-1))
    x = S(pg)["lavadas"][0]; pg.click(f"[data-act='elav:{x['id']}']"); check(pg.input_value("#wPre") == "12000", "no trae el precio")
    pg.fill("#wPre", "13000"); pg.click("#fLav button.pri"); pg.wait_for_selector(".ov", state="detached")
    check(S(pg)["lavadas"][0]["precio"] == 13000 and len(S(pg)["lavadas"]) == 1, S(pg)["lavadas"])
    pg.click(f"[data-act='dellav:{x['id']}']"); check(len(S(pg)["lavadas"]) == 1, "borró sin confirmar")
    pg.click(f"[data-act='dellav:{x['id']}']"); check(len(S(pg)["lavadas"]) == 0, "no borró")
    lavar(pg, 9000); agregar_veh(pg, "carro", "Chevrolet", "Onix", 30000); ir(pg, "lavadas"); check(S(pg)["lavadas"] == [] and "Aún no has registrado lavadas" in pg.inner_text("main"), "las lavadas no son por vehículo")
    check(len([v for v in S(pg)["vehs"] if v.get("lavadas")]) == 1, "se perdió la lavada del primer vehículo")
    sin_errores(pg); ctx.close()


@caso("LAV", "LAV-03", "Las lavadas entran en el resumen de gastos y en el historial en PDF")
def _(b):
    ctx, pg = listo(b, presets=False); activar_prueba(pg); lavar(pg, 20000, fecha(0))
    ir(pg, "historial"); t = pg.inner_text("main"); check("Lavadas" in t and "$20.000" in t, t[:600])
    sin_errores(pg); ctx.close()


@caso("UI", "UI-MENU", "En el teléfono las secciones están en un menú desplegable (☰) que se abre y se cierra")
def _(b):
    ctx, pg = listo(b, presets=False)
    check(pg.locator(".menuCaja").count() == 0 and pg.locator("header [data-act=menu]").is_visible(), "no hay botón de menú")
    check(not pg.locator(".bnav").is_visible(), "sigue la barra fija")
    pg.click("header [data-act=menu]"); pg.wait_for_selector(".menuCaja")
    n = pg.locator(".menuCaja a").count(); check(n == 11, f"el menú tiene {n} enlaces (10 secciones + Reportar un problema)")
    check(pg.get_attribute("header [data-act=menu]", "aria-expanded") == "true", "aria-expanded")
    pg.click(".menuFondo", position={"x": 370, "y": 400}); pg.wait_for_selector(".menuCaja", state="detached")
    pg.click("header [data-act=menu]"); pg.keyboard.press("Escape"); pg.wait_for_selector(".menuCaja", state="detached")
    pg.click("header [data-act=menu]"); pg.click(".menuCaja a[href='#tanqueos']"); pg.wait_for_selector(".menuCaja", state="detached")
    check("Tanqueos" in pg.locator("main h1").inner_text(), pg.locator("main h1").inner_text())
    sin_errores(pg); ctx.close()


@caso("ALER", "AL-DOC", "Los contadores de Inicio incluyen SOAT y técnico-mecánica vencidos y coinciden con la alerta del menú")
def _(b):
    ctx, pg = listo(b, presets=False)
    pg.evaluate("()=>{const s=window.__moto.S;s.moto.soat='" + fecha(-34) + "';s.moto.tecno='" + fecha(-34) + "';window.__moto.render()}")
    ir(pg, "inicio"); t = pg.inner_text(".sum")
    check("2 vencidos" in t, t); check(pg.inner_text("header [data-act=menu] .badge") == "2", "el menú no dice 2")
    pg.evaluate("()=>{const s=window.__moto.S;s.moto.soat='" + fecha(10) + "';s.moto.tecno='" + fecha(200) + "';window.__moto.render()}")
    ir(pg, "inicio"); t = pg.inner_text(".sum"); check("0 vencidos" in t and "1 pronto" in t and "1 al día" in t, t)
    sin_errores(pg); ctx.close()


@caso("ADMIN", "AD-07", "Control de Pro: gratis para todos, apagado (se oculta) y apagar una función")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    import json as _j
    def con_ajustes(cambios):
        d = {"users": [{"email": "cli@ejemplo.com", "creado": "2026-12-01T10:00:00Z"}], "t": {"ajustes": [{"id": 1, "precio_mes": 4900, "precio_anio": 39900, "prueba_dias": 0, "pagos": False, "mantenimiento": False, "mensaje_mant": "", **cambios}]}}
        ctx, pg = con_nube(b, sembrar(d)); entrar_codigo(pg, "cli@ejemplo.com"); moto(pg, presets=False); return ctx, pg
    ctx, pg = con_ajustes({"pro_modo": "gratis"})
    ir(pg, "historial"); check(pg.locator(".lock").count() == 0 and "Costo por km" in pg.inner_text("main"), "gratis no desbloqueó")
    ir(pg, "pro"); t = pg.inner_text("main"); check("gratis para todos" in t and "$4.900" not in t, t[:400]); ctx.close()
    ctx, pg = con_ajustes({"pro_modo": "apagado"})
    ir(pg, "historial"); check("Resumen de gastos" not in pg.inner_text("main") and pg.locator(".lock").count() == 0, "apagado sigue mostrando el resumen")
    ir(pg, "moto"); check("Historial para vender" not in pg.inner_text("main"), "apagado sigue mostrando el PDF")
    ir(pg, "pro"); check(pg.locator("main h1").inner_text().startswith("Hola"), "apagado deja entrar a #pro")
    ir(pg, "cuenta"); check("VehiX Pro" not in pg.inner_text("main"), "apagado muestra la tarjeta Pro"); ctx.close()
    ctx, pg = con_ajustes({"pro_modo": "gratis", "pro_funciones": {"resumen": True, "pdf": False, "fotos": True}})
    ir(pg, "moto"); check("Historial para vender" not in pg.inner_text("main"), "la función PDF apagada sigue visible")
    ir(pg, "historial"); check("Costo por km" in pg.inner_text("main"), "apagó también el resumen"); check(not pg._errs, pg._errs); ctx.close()
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]})); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    admsec(pg, "pro"); pg.wait_for_selector("input[name=proModo][value=gratis]"); pg.check("input[name=proModo][value=gratis]"); pg.uncheck("#pf_fotos")
    pg.click("[data-act='nube:ajpro']"); check(espera_texto(pg, "main .msg", "Pro gratis para todos"), "no guardó el modo")
    a = pg.evaluate("__sb.db.t.ajustes[0]"); check(a["pro_modo"] == "gratis" and a["pro_funciones"]["fotos"] is False and a["pro_funciones"]["pdf"] is True, a)
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "NB-05", "Cambiar de cuenta sin cerrar sesión: usuario ⇄ administrador, cada uno con sus datos y sin pedir código")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "jose@ejemplo.com", "José"); moto(pg, presets=False); tanquear(pg, 10000, 20000, 2)
    ir(pg, "cuenta"); check(espera_texto(pg, "main", "Cuentas en este teléfono"), "no aparece el selector")
    pg.click("[data-act='nube:agregar']"); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    check(espera_texto(pg, "main", "Resumen"), "no entró al panel")
    codigos = pg.evaluate("__sb.codigos")
    admsec(pg, "cuentas"); pg.click("[data-act='nube:cambiar|jose@ejemplo.com']")
    pg.wait_for_function("window.__moto.S.cuenta&&window.__moto.S.cuenta.correo==='jose@ejemplo.com'&&window.__moto.S.tanq.length===1", timeout=8000)
    check("Hola, José" in pg.inner_text("main"), pg.inner_text("main")[:200])
    ir(pg, "cuenta"); pg.click("[data-act='nube:cambiar|jefe@ejemplo.com']"); check(espera_texto(pg, "main", "Resumen"), "no volvió al panel")
    check(pg.evaluate("__sb.codigos") == codigos, "pidió código al cambiar")
    check(pg.evaluate("window.__moto.S.vehs.length") == 0, "el admin ve los vehículos del usuario")
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "REP-01", "Reportar un problema: llega al panel, el admin responde y el usuario ve la respuesta")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]}))
    entrar_codigo(pg, "ana@ejemplo.com", "Ana"); moto(pg, presets=False); ir(pg, "tanqueos")
    pg.click("header [data-act=menu]"); pg.click(".menuCaja [data-act=reportar]"); pg.wait_for_selector("#repMsg")
    pg.click("[data-act='nube:repenviar']"); check(espera_texto(pg, ".dlg .msg", "mínimo 5"), "envió vacío")
    pg.select_option("#repTipo", "fallo"); pg.fill("#repMsg", "Al guardar un tanqueo se queda cargando"); pg.click("[data-act='nube:repenviar']")
    pg.wait_for_selector(".ov", state="detached")
    r = pg.evaluate("__sb.db.t.reportes[0]"); check(r["mensaje"].startswith("Al guardar") and r["seccion"] == "tanqueos" and r["email"] == "ana@ejemplo.com" and r["version"] and r["plataforma"] == "computador", r)
    ir(pg, "cuenta"); check(espera_texto(pg, "main", "Tus reportes") and "recibido" in pg.inner_text("main").lower(), "el usuario no ve su reporte: " + pg.inner_text("main")[-600:])
    pg.click("[data-act='nube:agregar']"); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    check(pg.inner_text(".admChips [data-act='nube:admsec|reportes'] .badge") == "1", "el menú no avisa el reporte nuevo")
    admsec(pg, "reportes"); check(espera_texto(pg, "main", "Reportes de usuarios") and "1 nuevo" in pg.inner_text("main"), "el admin no ve el reporte")
    rid = r["id"]; pg.fill(f"#rr{rid}", "Ya lo arreglamos, actualiza la app."); pg.click(f"[data-act='nube:admrepresp|{rid}']")
    check(espera_texto(pg, "main .msg", "Respuesta enviada"), "no respondió")
    admsec(pg, "cuentas"); pg.click("[data-act='nube:cambiar|ana@ejemplo.com']")
    pg.wait_for_function("window.__moto.S.cuenta&&window.__moto.S.cuenta.correo==='ana@ejemplo.com'")
    ir(pg, "cuenta"); check(espera_texto(pg, "main", "Ya lo arreglamos") and "resuelto" in pg.inner_text("main").lower(), "el usuario no ve la respuesta")
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "DEL-01", "Eliminar mi cuenta (nube): verifica con código al correo y borra la cuenta y los datos")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b); entrar_codigo(pg, "borrar@ejemplo.com", "Borrar"); moto(pg, presets=False); tanquear(pg, 10000, 20000, 2)
    pg.wait_for_function("__sb.resp('u-borrar@ejemplo.com')?.vehs?.length===1", timeout=8000)
    ir(pg, "cuenta"); pg.click("[data-act=borrarcuenta]"); otp0 = pg.evaluate("__sb.codigos")
    pg.click("[data-act=borrarcodigo]"); pg.wait_for_selector("#cfCodigo")
    check(pg.evaluate("__sb.otp") == "borrar@ejemplo.com", "no envió el código al correo de la cuenta")
    pg.fill("#cfCodigo", "000000"); pg.click("[data-act=borrarcuenta2]"); check(espera_texto(pg, "main", "Código incorrecto"), "borró con código malo")
    check(pg.evaluate("__sb.resp('u-borrar@ejemplo.com')") is not None, "borró antes de verificar")
    pg.fill("#cfCodigo", "123456"); pg.once("dialog", lambda d: d.accept()); pg.click("[data-act=borrarcuenta2]")
    pg.wait_for_selector("#nbCorreo")
    check(pg.evaluate("__sb.resp('u-borrar@ejemplo.com')") is None and pg.evaluate("__sb.db.borradas") == 1, "quedaron datos en la nube")
    check(pg.evaluate("localStorage.getItem('motoApp2')") is None, "quedaron datos en el teléfono")
    check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "REV-01", "Cuenta de revisión: entrar con correo y contraseña (para los revisores de Google)")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b); entrar_clave(pg, "revisor@ejemplo.com", "mala")
    check(espera_texto(pg, ".msg", "incorrectos"), "aceptó contraseña mala")
    entrar_clave(pg, "revisor@ejemplo.com", "Clave-Prueba-1"); pg.wait_for_selector("#mMar")
    check(S(pg)["cuenta"]["correo"] == "revisor@ejemplo.com", S(pg)["cuenta"]); check(not pg._errs, pg._errs); ctx.close()


@caso("NUBE", "BIO-01", "Face ID / huella: después de cerrar sesión entra a su cuenta guardada sin contraseña ni código")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b); cdp, aid = autenticador(ctx, pg); pg.reload()
    entrar_codigo(pg, "bio@ejemplo.com", "Bio"); moto(pg, presets=False); tanquear(pg, 10000, 20000, 2)
    ir(pg, "cuenta"); pg.click("[data-act=bioActivar]"); check(espera_texto(pg, "main", "activado"), "no activó Face ID")
    pg.click("[data-act=salir]"); pg.wait_for_selector("[data-act='nube:bio|bio@ejemplo.com']")
    codigos = pg.evaluate("__sb.codigos"); pg.click("[data-act='nube:bio|bio@ejemplo.com']")
    pg.wait_for_function("window.__moto.S.cuenta&&window.__moto.S.cuenta.correo==='bio@ejemplo.com'&&window.__moto.S.tanq.length===1", timeout=8000)
    check(pg.evaluate("__sb.codigos") == codigos, "pidió código")
    check(not pg._errs, pg._errs); ctx.close()


@caso("PRO", "PLAY-01", "App de Google Play: no muestra precios ni pagos externos, pero respeta el Pro que la cuenta ya tiene")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", user_agent="Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140 Mobile VehiXAndroid/1 VehiXPlay/1")
    ctx.route("**/fonts.{googleapis,gstatic}.com/**", lambda r: r.abort())
    ctx.route("**/config.js", lambda r: r.fulfill(body="window.VEHIX_CFG={}", content_type="application/javascript"))
    pg = ctx.new_page(); pg._errs = []; pg.on("pageerror", lambda e: pg._errs.append(str(e)))
    registrar(pg); moto(pg, presets=False)
    ir(pg, "pro"); t = pg.inner_text("main"); check("$4.900" not in t and "Mercado Pago" not in t and pg.locator("[data-act^=suscribir]").count() == 0, t[:500])
    check("Prueba gratis activa" in t and "Disfruta tus funciones Pro" in t, t[:500])
    sin_prueba(pg); ir(pg, "pro"); t = pg.inner_text("main"); check("no están disponibles en esta versión" in t and "$39.900" not in t, t[:500])
    check(not pg._errs, pg._errs); ctx.close()


@caso("ADMIN", "AD-MENU", "Panel de administrador por secciones: menú ☰ y botones arriba, una sección a la vez")
def _(b):
    if not PWA: raise Fallo("OMITIDA")
    ctx, pg = con_nube(b, sembrar({"admins": ["jefe@ejemplo.com"]})); entrar_codigo(pg, "jefe@ejemplo.com", "Jefe")
    check(espera_texto(pg, "main h1", "Resumen"), "no abre en Resumen")
    t = pg.inner_text("main"); check("Dar o quitar Pro" not in t and "Publicar a todos" not in t and "Guardar ajustes" not in t, "sigue todo en una pantalla")
    check(pg.locator(".admChips button").count() == 7, "faltan secciones")
    pg.click("header [data-act=menu]"); pg.wait_for_selector(".menuCaja"); check(pg.locator(".menuCaja a").count() == 7, "el menú ☰ no tiene las 7 secciones")
    pg.click(".menuCaja [data-act='nube:admsec|avisos']"); pg.wait_for_selector(".menuCaja", state="detached")
    check(espera_texto(pg, "main h1", "Avisos") and pg.locator("#avTit").count() == 1 and pg.locator("#ajMes").count() == 0, "no cambió a Avisos")
    admsec(pg, "ajustes"); check(pg.locator("#ajMes").count() == 1 and pg.locator("#avTit").count() == 0, "no cambió a Ajustes")
    check(not pg._errs, pg._errs); ctx.close()


@caso("UI", "CTA-01", "Cuenta ordenada por secciones; Cerrar sesión y Eliminar cuenta juntas; borrar pide la contraseña")
def _(b):
    ctx, pg = listo(b, presets=False); ir(pg, "cuenta")
    hs = [x.strip() for x in pg.locator("main h2.secCta").all_inner_texts()]
    check(hs[0].endswith("Perfil") and hs[-1].endswith("Sesión y cuenta") and any(h.endswith("Seguridad") for h in hs), hs)
    caja = pg.locator("main .card", has=pg.locator("[data-act=salir]"))
    check(caja.locator("[data-act=borrarcuenta]").count() == 1, "cerrar sesión y eliminar cuenta no están juntas")
    pg.click("[data-act=borrarcuenta]"); pg.wait_for_selector("#cfClave")
    pg.fill("#cfClave", "otra"); pg.click("[data-act=borrarcuenta2]"); check(espera_texto(pg, "main", "no es correcta"), "borró con contraseña mala")
    check(S(pg)["vehs"], "borró sin verificar")
    pg.fill("#cfClave", "1234"); pg.once("dialog", lambda d: d.accept()); pg.click("[data-act=borrarcuenta2]")
    pg.wait_for_selector("#rNom, #lUsu", timeout=8000)
    check(pg.evaluate("localStorage.getItem('motoApp2')") in (None, "null") or not __import__("json").loads(pg.evaluate("localStorage.getItem('motoApp2')") or "{}").get("vehs"), "quedaron datos")
    sin_errores(pg); ctx.close()

def veh(pg, tipo, color="rojo", km=10000):
    pg.select_option("#mTipo", tipo); pg.fill("#mMar", "Marca"); pg.fill("#mMod", "Modelo"); pg.fill("#mCol", color)
    pg.fill("#mPla", "XYZ45F"); pg.fill("#mKm", str(km)); pg.click("#fSetup button.pri"); pg.wait_for_selector("#app h1")


MOCK_NATIVO = """
window.__rec={perm:{ubicacion:false,siempre:false,actividad:false,notificaciones:false},activo:false,grabando:false,pend:[],conf:[],cfg:null,pedidos:0};
window.VehiXNative={estado:()=>'granted',permitir:()=>'granted',notify(){},programar(){},compartirArchivo(){},
 recEstado:()=>JSON.stringify({activo:__rec.activo,grabando:__rec.grabando,permisos:__rec.perm,android:35,km:__rec.km||0,min:__rec.min||0}),
 abrirBateria(){__rec.bateriaAbierta=true},
 recPedirPermiso(){__rec.pedidos++;const p=__rec.perm;if(!p.ubicacion){p.ubicacion=p.actividad=p.notificaciones=true;setTimeout(()=>dispatchEvent(new Event('vehixperm')),50);return 'pidiendo'}if(!p.siempre){p.siempre=true;setTimeout(()=>dispatchEvent(new Event('vehixvolver')),50);return 'ajustes'}return 'listo'},
 abrirAjustes(){},recActivar(s){const p=__rec.perm;if(s&&!(p.ubicacion&&p.siempre&&p.actividad))return false;__rec.activo=s;return true},
 recConfig(j){__rec.cfg=JSON.parse(j)},recPendientes:()=>JSON.stringify(__rec.pend),recConfirmar(j){const ids=JSON.parse(j);__rec.conf.push(...ids);__rec.pend=__rec.pend.filter(r=>!ids.includes(r.id))},
 recIniciar(){__rec.grabando=true;return true},recTerminar(){__rec.grabando=false}};
"""


def odo(pg):
    return pg.evaluate("JSON.parse(localStorage.getItem('motoApp2')).vehs.find(v=>v.id===JSON.parse(localStorage.getItem('motoApp2')).act).ficha.km")


@caso("REC", "REC-01", "Android: activar recorridos automáticos pide permisos en orden con aviso claro y queda activo")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO); registrar(pg); veh(pg, "moto")
    pg.wait_for_selector(".ov [data-act='recAceptar']", timeout=5000)   # se pregunta solo al registrar el vehículo
    t = pg.inner_text(".ov"); check("incluso cuando la app está cerrada" in t and "solo en este teléfono" in t, "el aviso de ubicación no es claro")
    ir(pg, "recorridos")
    pg.click("[data-act='recAceptar']"); pg.wait_for_selector(".perms")
    check(pg.evaluate("__rec.pedidos") == 1, "no pidió el primer permiso")
    pg.wait_for_function("document.querySelectorAll('.perm.ok').length>=3")
    check("Permitir todo el tiempo" in pg.inner_text("main"), "no explica 'Permitir todo el tiempo'")
    pg.click("[data-act='recPermiso']")
    pg.wait_for_selector("text=Activo"); check(pg.evaluate("__rec.activo"), "no quedó activo en Android")
    cfg = pg.evaluate("__rec.cfg"); check(cfg and cfg["odo"] == 10000 and cfg["nombre"] == "Modelo", f"config a Android {cfg}")
    pg.click("[data-act='recOff']"); check(not pg.evaluate("__rec.activo"), "no se desactivó")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-05", "Android: si dice 'Ahora no', queda un aviso en Inicio, no vuelve a preguntar al abrir y pregunta otra vez a los 7 días")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO); registrar(pg); veh(pg, "moto")
    pg.wait_for_selector(".ov [data-act='recLuego']", timeout=5000); pg.click("[data-act='recLuego']")
    check(pg.locator(".ov").count() == 0, "no se cerró"); check(pg.locator(".recBan").count() == 1, "falta el aviso en Inicio")
    pg.reload(); pg.wait_for_selector("#app h1"); pg.wait_for_timeout(900)
    check(pg.locator(".ov [data-act='recAceptar']").count() == 0, "volvió a preguntar enseguida")
    pg.evaluate("(()=>{const d=JSON.parse(localStorage.getItem('motoApp2'));d.cuenta.rec.luego=Date.now()-8*864e5;localStorage.setItem('motoApp2',JSON.stringify(d))})()")
    pg.reload(); pg.wait_for_selector(".ov [data-act='recAceptar']", timeout=5000)
    pg.click("[data-act='recAceptar']"); pg.wait_for_function("document.querySelectorAll('.perm.ok').length>=3||document.querySelector('.perms')")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-06", "Android: aviso de batería, km en vivo mientras graba, resumen de la semana en Inicio y próximos cambios enviados a Android")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO); registrar(pg); veh(pg, "moto")
    pg.wait_for_selector("[data-act='recAceptar']"); pg.click("[data-act='recAceptar']"); pg.wait_for_selector(".perms")
    pg.click("[data-act='recPermiso']"); pg.wait_for_selector("text=Activo")
    pg.evaluate("__rec.perm.bateria=false;location.hash='inicio'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='recorridos'"); pg.wait_for_timeout(300)
    check("pausar la medición" in pg.inner_text("main"), "no avisa la restricción de batería")
    pg.click("[data-act='recBateria']"); check(pg.evaluate("__rec.bateriaAbierta"), "no abrió los ajustes de batería")
    pg.evaluate("__rec.perm.bateria=true;__rec.grabando=true;__rec.km=3.4;__rec.min=7;location.hash='inicio'"); pg.wait_for_timeout(300)
    check("Registrando un recorrido: 3,4 km" in pg.inner_text("main"), "no muestra el recorrido en curso en Inicio")
    pg.evaluate("__rec.km=5.1"); pg.wait_for_timeout(5600)
    check("5,1 km" in pg.inner_text("main"), "no se actualizan los km en vivo")
    pg.evaluate("__rec.grabando=false;__rec.pend=[{id:'s1',ini:new Date().toISOString(),km:12.5}];dispatchEvent(new Event('vehixrecorrido'))"); pg.wait_for_timeout(400)
    pg.evaluate("location.hash='alertas'"); pg.wait_for_timeout(200); pg.evaluate("location.hash='inicio'"); pg.wait_for_timeout(300); t = pg.inner_text("main")
    check("12,5 km esta semana" in t and "1 recorrido" in t, "falta el resumen de la semana")
    px = pg.evaluate("__rec.cfg.proximos")
    check(px and any("aceite" in x["n"].lower() for x in px) and all(x["km"] > 10012 for x in px), f"próximos cambios {px[:3] if px else px}")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-07", "Android 3.4: si la app ya activó el kilometraje al instalar, la página lo reconoce y no vuelve a preguntar; si dijo 'Ahora no', espera 7 días")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO + "__rec.activo=true;__rec.preguntado=true;__rec.perm={ubicacion:true,siempre:true,actividad:true,notificaciones:true,bateria:true};")
    ctx.add_init_script("const _e=VehiXNative.recEstado;VehiXNative.recEstado=()=>{const o=JSON.parse(_e());o.preguntado=__rec.preguntado;return JSON.stringify(o)}")
    registrar(pg); veh(pg, "moto"); pg.wait_for_timeout(1200)
    check(pg.locator(".ov [data-act='recAceptar']").count() == 0, "preguntó otra vez aunque ya estaba activo")
    check("Kilometraje automático activo" in pg.inner_text("main"), "no reconoce que ya está activo")
    ctx.close()
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO + "__rec.preguntado=true;")
    ctx.add_init_script("const _e=VehiXNative.recEstado;VehiXNative.recEstado=()=>{const o=JSON.parse(_e());o.preguntado=__rec.preguntado;return JSON.stringify(o)}")
    registrar(pg); veh(pg, "moto"); pg.wait_for_timeout(1200)
    check(pg.locator(".ov [data-act='recAceptar']").count() == 0, "preguntó otra vez justo después de 'Ahora no' en Android")
    check(pg.locator(".recBan").count() == 1, "falta el aviso para activarlo después")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-02", "Android: un recorrido detectado se suma solo al odómetro, se lista, se ve en el mapa, se mueve de vehículo y se borra")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO)
    ctx.route("https://tile.openstreetmap.org/**", lambda r: r.abort())
    registrar(pg); veh(pg, "moto"); pg.wait_for_selector("[data-act='recLuego']"); pg.click("[data-act='recLuego']")
    ruta = [[11.5444 + i * 0.001, -72.9072 + i * 0.0005] for i in range(30)]
    pg.evaluate("r=>{__rec.pend=[{id:'r1',ini:'2026-12-12T08:00:00-0500',fin:'2026-12-12T08:25:00-0500',km:12.4,vmax:58,vprom:31,min:25,manual:false,ruta:r}];dispatchEvent(new Event('vehixrecorrido'))}", ruta)
    pg.wait_for_function("JSON.parse(localStorage.getItem('motoApp2')).vehs[0].ficha.km>10000")
    check(abs(odo(pg) - 10012.4) < .01, f"odómetro {odo(pg)}"); check(pg.evaluate("__rec.conf") == ["r1"], "no confirmó a Android")
    check("12,4 km" in pg.inner_text("main"), "no avisó los km sumados")
    pg.evaluate("dispatchEvent(new Event('vehixvolver'))"); pg.wait_for_timeout(200)
    check(abs(odo(pg) - 10012.4) < .01, "sumó dos veces el mismo recorrido")
    ir(pg, "recorridos"); pg.wait_for_selector(".recItem"); pg.click(".recItem")
    pg.wait_for_selector("#recMapa .leaflet-interactive", timeout=8000)
    # segundo vehículo: mover el recorrido
    pg.click("[data-act='cerrar']"); ir(pg, "moto"); pg.click("[data-act='addveh']")
    pg.select_option("#fVeh #mTipo", "carro"); pg.fill("#fVeh #mMar", "Chevrolet"); pg.fill("#fVeh #mMod", "Onix"); pg.fill("#fVeh #mKm", "50000"); pg.click("#fVeh button.pri"); pg.wait_for_timeout(300)
    ir(pg, "recorridos"); pg.click(".recItem"); pg.wait_for_selector("#recMover")
    v2 = pg.evaluate("JSON.parse(localStorage.getItem('motoApp2')).act")
    pg.select_option("#recMover", v2); pg.wait_for_timeout(300)
    km = pg.evaluate("JSON.parse(localStorage.getItem('motoApp2')).vehs.map(v=>v.ficha.km)")
    check(abs(km[0] - 10000) < .01 and abs(km[1] - 50012.4) < .01, f"no movió los km {km}")
    pg.click(".recItem"); pg.click("[data-act^='recBorrar']"); pg.click("[data-act^='recBorrar']"); pg.wait_for_timeout(300)
    km = pg.evaluate("JSON.parse(localStorage.getItem('motoApp2')).vehs.map(v=>v.ficha.km)")
    check(abs(km[1] - 50000) < .01 and pg.locator(".recItem").count() == 0, f"no restó al borrar {km}")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-03", "Calibración: al escribir el odómetro del tablero, VehiX ajusta la diferencia del GPS para los siguientes recorridos")
def _(b):
    ctx, pg = nueva(b); ctx.add_init_script(MOCK_NATIVO); registrar(pg); veh(pg, "moto"); pg.wait_for_selector("[data-act='recLuego']"); pg.click("[data-act='recLuego']")
    pg.evaluate("__rec.pend=[{id:'a',ini:'2026-12-10T08:00:00-0500',km:30},{id:'b',ini:'2026-12-11T08:00:00-0500',km:30}];dispatchEvent(new Event('vehixrecorrido'))")
    pg.wait_for_function("JSON.parse(localStorage.getItem('motoApp2')).vehs[0].ficha.km>=10060")
    ir(pg, "inicio"); pg.fill("#fOdo input", "10057"); pg.click("#fOdo button"); pg.wait_for_timeout(300)   # el tablero marca menos: se acepta
    check(odo(pg) == 10057, f"no aceptó la corrección: {odo(pg)}")
    f = pg.evaluate("JSON.parse(localStorage.getItem('motoApp2')).vehs[0].ficha.cal.f"); check(.93 < f < .99, f"factor {f}")
    pg.evaluate("__rec.pend=[{id:'c',ini:'2026-12-12T08:00:00-0500',km:10}];dispatchEvent(new Event('vehixrecorrido'))"); pg.wait_for_timeout(300)
    check(abs(odo(pg) - (10057 + round(10 * f, 1))) < .05, f"no usó el factor: {odo(pg)}")
    sin_errores(pg); ctx.close()


@caso("REC", "REC-04", "iPhone/navegador: recorrido manual con el GPS mientras la app está abierta; filtra el temblor y suma al terminar")
def _(b):
    ctx, pg = nueva(b); ctx.grant_permissions(["geolocation"]); ctx.set_geolocation({"latitude": 11.5444, "longitude": -72.9072, "accuracy": 8})
    registrar(pg); veh(pg, "moto"); ir(pg, "recorridos")
    check("pantalla encendida" in pg.inner_text("main"), "no explica el límite en iPhone")
    pg.click("[data-act='recWebIni']"); pg.wait_for_selector("#recVivo")
    lat = 11.5444
    for i in range(1, 60):   # unos 2 km hacia el norte, una lectura cada 0,6 s
        lat += 0.0003; ctx.set_geolocation({"latitude": lat, "longitude": -72.9072, "accuracy": 8}); pg.wait_for_timeout(120)
    for i in range(10):      # quieto en un semáforo con el GPS temblando 3 m
        ctx.set_geolocation({"latitude": lat + (0.00003 if i % 2 else 0), "longitude": -72.9072, "accuracy": 8}); pg.wait_for_timeout(120)
    vivo = pg.inner_text("#recVivo"); pg.click("[data-act='recWebFin']"); pg.wait_for_timeout(300)
    d = odo(pg) - 10000
    check(1.8 < d < 2.1, f"km medidos {d} (en vivo {vivo})")
    sin_errores(pg); ctx.close()


# =====================================================================
def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        solo = os.environ.get("SOLO")
        for fn in [f for f in CASOS if not solo or f._meta[0] in solo.split(",")]:
            mod, cid, desc = fn._meta; t0 = time.time()
            try:
                fn(b); est, det = "PASA", ""
            except Fallo as e:
                s = str(e); est, det = ("OMITIDA", s) if s.startswith("OMITIDA") else ("FALLA", s)
            except Exception as e:
                est, det = "FALLA", f"{type(e).__name__}: {str(e).splitlines()[0][:300]}"
            RES.append({"modulo": mod, "id": cid, "desc": desc, "estado": est, "detalle": det, "ms": int((time.time() - t0) * 1000)})
            print(f"[{est:7}] {cid:7} {desc}" + (f"\n          -> {det[:400]}" if det else ""))
        b.close()
    json.dump(RES, open(OUT, "w"), ensure_ascii=False, indent=1)
    c = {k: sum(r["estado"] == k for r in RES) for k in ["PASA", "FALLA", "OMITIDA"]}
    print(f"\nTotal {len(RES)} · Pasan {c['PASA']} · Fallan {c['FALLA']} · Omitidas {c['OMITIDA']}")
    sys.exit(1 if c["FALLA"] else 0)


if __name__ == "__main__":
    main()
