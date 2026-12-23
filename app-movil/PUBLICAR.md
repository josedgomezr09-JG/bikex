# VehiX 4 · App nativa (Android + iPhone) con kilometraje automático

La app web de VehiX va **empacada dentro** de una app nativa hecha con **Capacitor 8**. El kilometraje automático
lo hace **Transistorsoft Background Geolocation 9**: detecta con los sensores cuándo empiezas a moverte y cuándo te
detienes, mide los km con el GPS (también con la app cerrada) y la app los suma al odómetro.

- Código: carpeta `app-movil/` (rama `app-movil`).
- Puente con la app web: `src/vehix-nativo.js` (crea `window.VehiXNative`, el mismo que usaba la app de Android anterior).
- Lógica de recorridos (probada): `src/recorridos.js` → `node pruebas/recorridos.test.mjs`.
- Android con la app cerrada: `android/app/src/main/java/co/vehix/app/BackgroundGeolocationHeadlessTask.java`
  (avisa "Recorrido registrado" y "Ya te toca…").
- Compilación: GitHub Actions `.github/workflows/app-movil.yml` → rama `compilaciones-movil`.

## 1. Probar ya (gratis)
Transistorsoft funciona sin licencia en versiones de prueba (debug).
1. Instala `VehiX-4.0-prueba.apk` en un Android (se instala encima de la versión anterior y conserva los datos).
2. Al abrir sale el aviso "Kilometraje automático" → **Activar** → permitir ubicación → **Permitir todo el tiempo**.
3. Sal a manejar 10 minutos sin abrir la app. Al detenerte unos 4 minutos llega "Recorrido registrado".
4. Abre VehiX: el odómetro ya está actualizado y el recorrido sale en ☰ → Recorridos con su mapa.

## 2. Publicar en Google Play
1. **Licencia de Transistorsoft** (pago único, US$399 por una app, 1 año de actualizaciones):
   compra en transistorsoft.com y genera una clave **v9** para el identificador **`co.vehix.app`**.
2. Pon la clave como secreto de GitHub (la pones tú; no me la mandes por el chat):
   repositorio → **Settings → Secrets and variables → Actions → New repository secret** →
   nombre `TS_LICENSE`, valor: la clave.
3. Avísame: compilo el AAB de publicación (ya con la licencia), lo firmo con la llave de VehiX y te lo paso.
4. En Play Console: **Pruebas → Prueba cerrada → Crear versión** → sube el AAB.
5. Declaraciones (Política → Contenido de la app):
   - **Permisos de ubicación** (segundo plano): función "registrar recorridos y sumar los km al odómetro
     automáticamente"; video de 30–60 s mostrando el aviso, los permisos y un recorrido registrado.
   - **Servicios en primer plano**: tipo ubicación, mismo video.
   - **Ubicación precisa**: desde el 27 de enero de 2027 Google pide justificar por qué no basta la aproximada
     (medir los km de un recorrido necesita la precisa).
   - **Seguridad de los datos**: ubicación precisa, opcional, procesada en el teléfono; a la nube solo el resumen.

## 3. Publicar en la App Store (iPhone)
No hace falta Mac: se compila en los Mac de GitHub.
1. **Apple Developer Program**: US$99 al año (developer.apple.com → Enroll), como persona.
2. En **App Store Connect**: crea la app con el identificador **`co.vehix.app`**.
3. Crea una **clave de API** (Users and Access → Integrations → App Store Connect API → nueva clave con rol
   App Manager). Guarda como secretos de GitHub (tú mismo): `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_ID` y el archivo
   `.p8` en `APPSTORE_P8`.
4. La licencia de Transistorsoft también se pone en iPhone (mismo secreto `TS_LICENSE` si la clave cubre
   `co.vehix.app` en iOS; confírmalo en su panel al generarla).
5. Avísame: agrego la firma y la subida automática a **TestFlight**, para que la pruebes en tu iPhone.
6. Para la revisión de Apple: cuenta de prueba (la creas tú en Supabase) y una nota explicando las funciones
   nativas: recorridos automáticos en segundo plano, notificaciones locales, funciona sin internet.

## Costos
| Qué | Cuánto |
|---|---|
| Google Play (ya pagado) | US$25 una vez |
| Licencia Transistorsoft | US$399 una vez (1 año de actualizaciones) |
| Apple Developer Program | US$99 al año |
