# Publicar VehiX en Google Play — paso a paso

Todo lo que dice **(listo)** ya está hecho y viene en este paquete. Lo que dice **(tú)** lo haces en Play Console.

---

## 0. Lo que necesitas antes de empezar
- Cuenta de **Google Play Console** aprobada (personal, US$25, cédula). **(tú)**
- Haber verificado un **teléfono Android** con la app *Play Console*. **(tú)**
- **12 probadores** con Android y su Gmail. **(tú)**
- Archivo **VehiX-playstore.aab** (Android 16 / API 36, versión 3.0, código 3). **(listo)**
- Ícono 512×512, imagen destacada 1024×500 y capturas. **(listo, carpeta `tienda/`)**
- Política de privacidad: `https://josedgomezr09-jg.github.io/bikex/privacidad.html` **(listo)**
- Página para borrar cuenta: `https://josedgomezr09-jg.github.io/bikex/eliminar-cuenta.html` **(listo)**

## 1. Crear la app en Play Console **(tú)**
1. Play Console → **Crear app**.
2. Nombre: **VehiX: mantenimiento de moto y carro**.
3. Idioma predeterminado: **Español (Latinoamérica) – es-419**.
4. ¿App o juego?: **App**. ¿Gratis o de pago?: **Gratis**.
5. Acepta las declaraciones y toca **Crear app**.

## 2. Firma de la app
- Cuando subas el AAB por primera vez, Play te ofrece **Firma de apps de Google Play**: acéptala.
- El archivo ya viene firmado con la **llave de carga de VehiX** (la de `VehiX-llave-de-firma.zip`).
  **Guárdala en un lugar seguro y no la compartas**: sin ella no puedes subir actualizaciones
  (si se pierde, Google permite cambiarla con un trámite).

## 3. Prueba cerrada con 12 personas (obligatorio para cuentas personales nuevas) **(tú)**
1. **Pruebas → Prueba cerrada → Crear pista** (nombre: *Probadores VehiX*).
2. **Probadores → Crear lista de correos**: pega los 12 Gmail.
3. **Crear versión** → sube `VehiX-playstore.aab`.
   Notas de la versión: `Primera versión de VehiX: alertas de mantenimiento, tanqueos, lavadas, lujos y gastos.`
4. **Revisar y lanzar**. Google la revisa (unas horas o pocos días).
5. Copia el **enlace para unirse a la prueba** y mándaselo a los 12. Cada uno:
   abre el enlace con su Gmail → **Acepto** → instala VehiX desde Play Store → la deja instalada y la abre de vez en cuando.
6. Espera **14 días seguidos** con al menos 12 probadores. Luego en el **Panel** aparece **Solicitar acceso a producción**:
   respondes unas preguntas sobre la prueba (abajo te dejo respuestas sugeridas).

> Quien tenga el APK que les mandamos antes debe **desinstalarlo** antes de instalar desde Play Store
> (Google firma la app con su propia llave). Sus datos no se pierden: están en su cuenta en la nube.

## 4. Ficha de Play Store **(tú, copiando y pegando)**
**Presencia en Play Store → Ficha principal**

**Nombre (máx. 30):**
```
VehiX: mantenimiento de moto
```
**Descripción breve (máx. 80):**
```
Alertas de aceite, piezas y SOAT. Tanqueos, lavadas y gastos de moto y carro.
```
**Descripción completa:**
```
VehiX te avisa cuándo cambiar el aceite, las pastillas de freno, la cadena y cada pieza de tu moto o carro, y lleva la cuenta de todo lo que gastas en él.

🔔 ALERTAS A TIEMPO
• Aceite, filtros, frenos, llantas, cadena, rodamientos y más, por kilómetros o por tiempo.
• Te avisa antes de que venzan el SOAT y la revisión técnico-mecánica.
• Notificaciones aunque la app esté cerrada.

⛽ TANQUEOS Y CONSUMO
• Registra cada tanqueo con fecha, hora, valor y kilometraje.
• Calcula tu consumo real (km por galón) y el costo por kilómetro.

🫧 LAVADAS, LUJOS E HISTORIAL
• Guarda cada lavada con su precio y su día.
• Lleva tus lujos y accesorios con lo que pagaste.
• Historial completo de cambios y servicios, con costo y taller.

🏍️🚗 MOTO Y CARRO EN UNA SOLA APP
• Agrega todos tus vehículos; cada uno con sus propias alertas y gastos.

☁️ TUS DATOS SEGUROS
• Crea tu cuenta con correo y contraseña; verificas tu correo con un código.
• Entra con tu contraseña, Face ID o huella.
• Tus datos se guardan en tu cuenta y los recuperas si cambias de teléfono.
• Puedes eliminar tu cuenta cuando quieras desde la app.

⭐ VEHIX PRO (1 mes gratis al registrarte)
• Resumen de gastos con gráfica por mes y costo por km.
• Historial en PDF para vender tu vehículo mejor.
• Fotos de tus facturas.

¿Encontraste un fallo o tienes una idea? Usa "Reportar un problema" dentro de la app.
```
**Gráficos:**
- Ícono: `tienda/icono-512.png`
- Imagen destacada: `tienda/imagen-destacada-1024x500.png`
- Capturas de teléfono (sube estas, en este orden): `tienda/captura-1-inicio.png` … `captura-7-menu.png`

**Categoría:** Auto y vehículos. **Etiquetas:** mantenimiento, motos, autos.
**Correo de contacto:** vehix.app1@gmail.com · **Sitio web:** `https://josedgomezr09-jg.github.io/bikex/`

## 5. Contenido de la app (Política → Contenido de la app) **(tú)**
| Pregunta | Respuesta |
|---|---|
| Política de privacidad | `https://josedgomezr09-jg.github.io/bikex/privacidad.html` |
| Acceso a la app | **Toda o parte de la funcionalidad está restringida** → agrega instrucciones (ver paso 6) |
| Anuncios | **No, la app no contiene anuncios** |
| Clasificación de contenido | Cuestionario: categoría **Utilidad / productividad**; responde **No** a violencia, sexo, lenguaje, drogas, apuestas, interacción entre usuarios y compras de bienes digitales dentro de la app → queda **Para todos / 3+** |
| Público objetivo | **18 años o más** (no está dirigida a niños) |
| App de noticias | No |
| Apps de salud / VPN / préstamos / gobierno | No |
| Funciones financieras | No (no ofrece servicios financieros) |
| Eliminación de cuentas | URL: `https://josedgomezr09-jg.github.io/bikex/eliminar-cuenta.html` |

### Seguridad de los datos (Data safety)
- ¿Recopila o comparte datos?: **Sí, recopila. No comparte** con terceros.
- ¿Datos cifrados en tránsito?: **Sí**. ¿El usuario puede pedir que se borren?: **Sí**.
- Tipos de datos que se **recopilan**:
  - **Información personal → Nombre** y **Dirección de correo electrónico**: funcionalidad de la app y gestión de la cuenta. Obligatorio.
  - **Fotos y videos → Fotos** (facturas): funcionalidad de la app. **Opcional**. *(Se guardan solo en el teléfono; si prefieres, márcalo como no recopilado.)*
  - **Actividad en la app → Interacciones con la app**: estadísticas (Analytics). Obligatorio.
  - **Info y rendimiento de la app → Registros de fallos / diagnósticos**: cuando el usuario envía un reporte. Opcional.
  - **Identificadores de dispositivo**: código aleatorio del teléfono para estadísticas. Obligatorio.
  - Datos del vehículo, gastos y tanqueos: **Otro contenido generado por el usuario** → funcionalidad de la app.
  - **Fotos y videos → Videos** (vuelta 360° del vehículo): **no se recopila**, porque se procesa y se guarda solo en el teléfono. Se puede dejar sin marcar.
  - **Ubicación → Ubicación precisa** (y aproximada): funcionalidad de la app (medir recorridos y kilometraje). **Opcional** (solo si el usuario activa Recorridos). Se procesa en el teléfono; a la nube va solo el resumen (km, fecha). No se comparte.
- **No** se recopila: contactos, datos financieros de pago (los pagos no se hacen en esta versión), salud, mensajes.

### 5b. Permisos de ubicación en segundo plano (versión 3.1 en adelante)
Google revisa con cuidado las apps que usan la ubicación con la app cerrada. En **Política → Contenido de la app → Permisos de ubicación** responde:

| Pregunta | Respuesta |
|---|---|
| ¿Qué función usa la ubicación en segundo plano? | **Recorridos automáticos:** VehiX detecta cuando el usuario va en su moto o carro, mide el recorrido con el GPS y suma los kilómetros al odómetro para avisarle a tiempo de los cambios de aceite y piezas. |
| ¿Por qué necesita segundo plano? | El usuario va manejando: no puede tener la app abierta. El recorrido debe medirse con la pantalla apagada y la app cerrada. |
| Aviso destacado | Antes de pedir el permiso, la app muestra la pantalla "Uso de tu ubicación" con el texto exigido por Google ("recopila datos de ubicación… incluso cuando la app está cerrada o no se está usando"). |
| Video | Sube a YouTube (como **No listado**) un video de 30–60 s grabado en el teléfono: abrir VehiX → menú ☰ → Recorridos → Activar → pantalla "Uso de tu ubicación" → Aceptar → permisos (elegir "Permitir todo el tiempo") → salir a manejar unos minutos → la notificación "Registrando recorrido" → al llegar, la notificación "Recorrido registrado" y el odómetro actualizado en la app. Pega el enlace. |

Además, en **Contenido de la app → Servicios en primer plano** declara: tipo **Ubicación**, función "medir el recorrido del vehículo mientras el usuario maneja", y el mismo video.

Si Google rechaza la ubicación en segundo plano, la app sigue funcionando: se puede publicar sin ese permiso y el usuario inicia el recorrido a mano.

## 6. Acceso para los revisores de Google **(tú, en Supabase)**
Google necesita entrar a la app. Como VehiX usa código por correo, crea una cuenta de revisión con contraseña:
1. Supabase → tu proyecto **VehiX** → **Authentication → Users → Add user → Create new user**.
2. Correo: `revisor.vehix@gmail.com` (o cualquiera tuyo) · Contraseña: **invéntala tú** (mín. 8, con números) · marca **Auto Confirm User**.
3. En Play Console → **Acceso a la app → Agregar instrucciones**:
   ```
   Nombre: Cuenta de revisión
   Usuario: revisor.vehix@gmail.com
   Contraseña: (la que creaste)
   Instrucciones: En la pantalla "Iniciar sesión" escriba el correo y la contraseña y toque Entrar.
   Luego registre un vehículo de ejemplo. No necesita código de verificación.
   ```
4. Opcional: en el **Panel de administrador** de VehiX dale Pro por 1 año a esa cuenta para que revisen todo.

## 7. Pagos en la versión de Play Store (ya resuelto en la app)
- En Colombia, Google no permite vender la suscripción con Mercado Pago **dentro** de la app de Play Store.
- La versión de Play Store **no muestra precios ni botones de pago** (lo detecta sola). Muestra el Pro que la cuenta ya tenga
  (prueba de 1 mes, regalo del administrador o pago hecho en la web).
- En la web (iPhone/Safari) y en el APK directo sí se puede pagar con Mercado Pago cuando enciendas los pagos.

## 8. Producción **(tú)**
1. Tras los 14 días: **Panel → Solicitar acceso a producción**. Respuestas sugeridas:
   - ¿Cómo reclutaste probadores?: *Familiares y amigos que usan moto o carro.*
   - ¿Qué comentarios recibiste?: *Pedían registrar lavadas, editar el historial y un menú más cómodo; los agregamos.*
   - ¿Qué cambiaste?: *Se agregaron Lavadas, edición del historial, menú desplegable y reportes de fallos.*
2. Cuando lo aprueben: **Producción → Crear versión** → usa el mismo AAB (o uno nuevo con versión mayor) → país **Colombia** (y otros si quieres) → **Revisar y lanzar**.

## 9. Actualizaciones futuras
- La app de Play carga VehiX desde la web: **casi todos los cambios llegan solos**, sin subir nada nuevo a Play Store.
- Solo hay que subir un AAB nuevo si cambia la parte de Android (ícono, permisos, notificaciones). Lo compila GitHub
  automáticamente (pestaña **Actions** del repositorio) y se firma con la misma llave.
