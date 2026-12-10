# Activar la nube y los pagos de VehiX (Supabase + Mercado Pago)

Mientras no hagas esto, la app funciona normal en cada teléfono: la prueba gratis de 1 mes (30 días) desbloquea
las funciones Pro y los botones de pago dicen "Los pagos se activan muy pronto".

Al activarlo:
- Todos (gratis) entran con su **correo y un código de 6 dígitos**, sin contraseña.
- Los datos de cada persona se guardan en **su cuenta** y se recuperan en cualquier teléfono.
- Al cerrar sesión el teléfono queda limpio para otra persona de la familia.
- Quien ya usaba VehiX en su teléfono ve en **Cuenta** el botón para guardar sus datos en la nube.
- VehiX Pro (pago) incluye las gráficas, el PDF y las fotos de facturas.

**Nunca le envíes a nadie (ni a Claude) tus contraseñas, tu Access Token de Mercado Pago ni la
`service_role key` de Supabase.** Esas claves solo se pegan en los paneles que se indican abajo.

---

## 1. Mercado Pago (para cobrar)

1. Crea tu cuenta en mercadopago.com.co y **verifica tu identidad** (cédula y selfie).
2. Entra a **Tus integraciones** → mercadopago.com.co/developers/panel/app → **Crear aplicación**.
   - Nombre: `VehiX`
   - Tipo de pago: **Pagos online** → **Suscripciones**.
3. En la app, abre **Credenciales de producción** y copia el **Access Token** (empieza por `APP_USR-`).
   Guárdalo; lo pegas en el paso 3.
4. Para probar sin plata real usa primero las **Credenciales de prueba** y las cuentas de prueba que te da el mismo panel.

## 2. Supabase (cuentas, nube y estado de la suscripción)

1. Crea una cuenta gratis en supabase.com → **New project** (región: São Paulo, la más cercana).
2. **SQL Editor** → New query → pega todo el archivo `supabase/esquema.sql` → **Run**.
3. **Correos gratis** (el correo que trae Supabase solo envía a los miembros de tu equipo, no a tus usuarios):
   - **Opción gratis para empezar: un Gmail solo para VehiX** (ej. vehix.app@gmail.com, hasta ~500 correos al día).
     En ese Gmail activa la verificación en 2 pasos → myaccount.google.com/apppasswords → crea una
     "contraseña de aplicación" llamada Supabase (16 letras). No es tu contraseña normal.
   - En Supabase → **Authentication → Emails → SMTP Settings** → Enable custom SMTP:
     Host `smtp.gmail.com`, Puerto `465`, Usuario = ese Gmail, Contraseña = la contraseña de aplicación,
     Remitente = ese Gmail, Nombre `VehiX`.
   - En **Authentication → Rate Limits** sube "emails por hora" a 100.
   - Cuando tengas muchos usuarios, cambia a Resend (3.000 correos gratis al mes) con un dominio propio.
4. **Authentication → Email Templates → Magic Link** (y también **Confirm signup**): cambia el texto para que muestre el código:
   ```
   <h2>Tu código de VehiX</h2>
   <p>Escribe este código en la app: <b>{{ .Token }}</b></p>
   ```
5. **Authentication → Providers → Email**: deja activado Email y en "Email OTP Length" deja 6.
6. **Project Settings → API**: copia **Project URL** y la **anon public key** (estas dos sí son públicas).

## 3. Subir el servidor de pagos (2 funciones)

En tu computador (una sola vez):

```bash
npm install -g supabase
supabase login
cd servidor
supabase link --project-ref TU_REF          # el código que sale en la URL de tu proyecto
supabase secrets set MP_ACCESS_TOKEN=APP_USR-xxxx   # tu Access Token de Mercado Pago
supabase secrets set APP_URL=https://josedgomezr09-jg.github.io/bikex/
supabase functions deploy crear-suscripcion
supabase functions deploy webhook-mp --no-verify-jwt
```

## 4. Conectar el aviso de pagos (webhook)

1. En el panel de tu app de Mercado Pago → **Webhooks** → **Configurar notificaciones**.
2. URL de producción: `https://TU_REF.supabase.co/functions/v1/webhook-mp`
3. Eventos: marca **Planes y suscripciones** (subscription_preapproval y subscription_authorized_payment).
4. Guarda y copia la **Clave secreta** que aparece. Luego:
   ```bash
   supabase secrets set MP_WEBHOOK_SECRET=la_clave_secreta
   ```

## 5. Encender los pagos en la app

Edita `config.js` en el repositorio (GitHub → bikex → config.js → lápiz ✏️):

```js
window.VEHIX_CFG = {
  supabaseUrl: 'https://TU_REF.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...'
};
```

Commit. En unos minutos la app pedirá el correo y el código para entrar, guardará los datos en la nube
y los botones de pago abrirán Mercado Pago. Cuando el pago se aprueba, el webhook marca al usuario como
Pro y la app lo detecta sola.

## 6. Antes de lanzar

- Reemplaza `CORREO_DE_CONTACTO@ejemplo.com` en `terminos.html` y `privacidad.html` por tu correo de soporte.
- Haz una compra de prueba con las credenciales de prueba y verifica en Supabase → Table Editor →
  `suscripciones` que aparece `authorized` y `pro_hasta`.
- Si vendes, consulta con un contador sobre facturación (DIAN) y RUT.

## Cómo funciona

```
App (botón Suscribirme) ─► función crear-suscripcion ─► Mercado Pago crea la suscripción
       ▲                                                        │ el usuario paga
       │ lee pro_hasta                                          ▼
   Supabase  ◄──────────── función webhook-mp ◄──── aviso de pago aprobado / renovado / cancelado
```

- La suscripción queda ligada al usuario con `external_reference = id del usuario`.
- Cada cobro aprobado extiende `pro_hasta` hasta el siguiente cobro + 3 días de gracia.
- Si cancela, sigue siendo Pro hasta el final de lo que ya pagó.
- Cada usuario solo puede leer y guardar sus propios datos (lo controla la base de datos, no la app).
