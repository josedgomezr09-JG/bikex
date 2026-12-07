# VehiX — versión instalable

**App en línea:** https://josedgomezr09-jg.github.io/bikex/  
En iPhone: ábrela en Safari → Compartir → *Agregar a pantalla de inicio*.

App para llevar el mantenimiento de la moto: cambios de aceite, piezas (rodamientos, frenos, llantas, kit de arrastre…), tanqueos, SOAT y técnico-mecánica, con notificaciones.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La app completa |
| `manifest.json` | Permite instalarla como app en el celular o el PC |
| `sw.js` | Service worker: funciona sin internet y maneja las notificaciones |
| `icon-192.png`, `icon-512.png` | Íconos de la app |
| `INICIAR.bat` / `iniciar.sh` | Abren la app en tu computador (localhost) |

Tus datos se guardan en el navegador del dispositivo donde abras la app. Usa **Cuenta → Respaldo** para copiar tus datos y pasarlos a otro dispositivo.

---

## Opción A: probar en el computador (localhost)

1. Descomprime la carpeta `VehiX`.
2. Necesitas **Python** instalado (en Windows, marca "Add Python to PATH" al instalarlo).
3. Doble clic en **`INICIAR.bat`**. Se abre `http://localhost:8000`.
   - Si usas VS Code, también sirve la extensión **Live Server** (clic derecho en `index.html` → *Open with Live Server*).
4. Crea tu cuenta y registra tu moto.
5. Ve a **Cuenta → Activar notificaciones** → *Permitir*. Luego pulsa **Probar notificación**.
6. (Opcional) En Chrome o Edge, en el ícono de instalar de la barra de direcciones → **Instalar**.

> Abrir el `index.html` con doble clic (dirección `file://...`) no sirve para las notificaciones: debe ser por `http://localhost`.

---

## Opción B: usarla en el celular (recomendado)

Las notificaciones solo funcionan en una dirección segura (**https**). Al celular no le sirve `localhost`, así que lo más fácil es publicar la carpeta gratis en **GitHub Pages**:

1. Crea una cuenta en github.com (gratis).
2. **New repository** → nombre `vehix` → *Public* → **Create**.
3. **Add file → Upload files** → arrastra todos los archivos de la carpeta → **Commit changes**.
4. **Settings → Pages** → en *Branch* elige `main` y `/ (root)` → **Save**.
5. En 1–2 minutos queda en `https://TU-USUARIO.github.io/vehix/`.
6. Abre ese enlace en **Chrome del celular** → menú ⋮ → **Agregar a la pantalla principal / Instalar app**.
7. Abre la app desde el ícono → **Cuenta → Activar notificaciones**.

### Cómo funcionan los avisos

- La app revisa las alertas cada vez que la abres y cada 30 minutos mientras está abierta. Avisa **una vez al día por cada alerta**: aceite o piezas vencidas o próximas, SOAT y técnico-mecánica a 30 días, y kilometraje sin actualizar.
- Si tocas la notificación, se abre la sección **Alertas**.
- **Límite:** con la app totalmente cerrada, el navegador no la despierta solo. Para avisos con la app cerrada se necesita la versión Android nativa (siguiente paso del proyecto), que programa las notificaciones en el sistema del teléfono.

---

## Pruebas

- **`reporte-pruebas.html`**: resultados de las 47 pruebas (todas pasan) y defectos corregidos.
- **`pruebas/test_app.py`**: la suite automatizada, organizada por módulos. Para correrla:

```
pip install playwright
python -m playwright install chromium
python -m http.server 8765          (en la carpeta VehiX)
python pruebas/test_app.py http://localhost:8765/
```

## VehiX Pro (v2.2)

- Funciones Pro: resumen de gastos con gráfica y costo por km, historial en PDF, fotos de facturas, copia en la nube.
- Prueba gratis de 7 días. Precio: $4.900/mes o $39.900/año con Mercado Pago.
- `config.js`: vacío = pagos apagados. Para activarlos sigue `servidor/GUIA-ACTIVAR-PAGOS.md`.
- `servidor/`: base de datos (Supabase) y funciones de pago (Mercado Pago).
- `terminos.html` y `privacidad.html`: Términos y Política de privacidad (Ley 1581 de 2012).
