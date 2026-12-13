package co.vehix.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** VehiX para Android (versión Play Store, Android 16): abre la app web a pantalla completa respetando las barras del sistema. */
public class MainActivity extends Activity {
    static final String HOST = "josedgomezr09-jg.github.io";
    static final String URL = "https://" + HOST + "/bikex/";
    static final String SIN_RED = "<!DOCTYPE html><html lang='es'><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
        + "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05070b;color:#eef2f8;font:17px system-ui,sans-serif;text-align:center;padding:24px}"
        + "a{display:inline-block;margin-top:18px;background:#1769ff;color:#fff;border-radius:12px;padding:14px 26px;text-decoration:none;font-weight:700}</style></head>"
        + "<body><div><h2>Sin conexión</h2><p>La primera vez VehiX necesita internet para cargar.<br>Después funciona también sin conexión.</p>"
        + "<a href='" + URL + "'>Reintentar</a></div></body></html>";

    private WebView web;
    private static java.lang.ref.WeakReference<MainActivity> viva = new java.lang.ref.WeakReference<>(null);

    /** Avisa a la app web (si está abierta) que pasó algo, por ejemplo que terminó un recorrido. */
    static void avisarWeb(final String evento) {
        final MainActivity a = viva.get();
        if (a == null || a.web == null) return;
        a.runOnUiThread(() -> a.web.evaluateJavascript("window.dispatchEvent(new Event('" + evento + "'))", null));
    }
    private ValueCallback<Uri[]> elegir;
    static final int FOTO = 7;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 7, 11));
        // Android 15+ dibuja la app detrás de las barras: se deja espacio para la barra de estado, la de navegación y el teclado
        final FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.rgb(5, 7, 11));
        raiz.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        raiz.setOnApplyWindowInsetsListener((v, ins) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets b = ins.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets k = ins.getInsets(WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, Math.max(b.bottom, k.bottom));
            } else {
                v.setPadding(ins.getSystemWindowInsetLeft(), ins.getSystemWindowInsetTop(), ins.getSystemWindowInsetRight(), ins.getSystemWindowInsetBottom());
            }
            return ins;
        });
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Color.rgb(5, 7, 11));
            getWindow().setNavigationBarColor(Color.rgb(5, 7, 11));
        }
        setContentView(raiz);
        // Botón/gesto atrás (Android 13+ usa la nueva navegación predictiva)
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> {
                if (web.canGoBack()) web.goBack(); else finish();
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " VehiXAndroid/1 VehiXPlay/1"); // VehiXPlay: la app oculta los pagos externos (reglas de Google Play)

        web.addJavascriptInterface(new Puente(this), "VehiXNative");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (elegir != null) elegir.onReceiveValue(null);
                elegir = cb;
                try { startActivityForResult(Intent.createChooser(p.createIntent(), "Elegir archivo"), FOTO); }
                catch (Exception e) { elegir = null; return false; }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, int codigo, String desc, String url) {
                if (url != null && url.startsWith(URL)) {
                    v.loadDataWithBaseURL("https://" + HOST + "/", SIN_RED, "text/html", "utf-8", null);
                }
            }
        });

        viva = new java.lang.ref.WeakReference<>(this);
        Avisos.crearCanal(this);
        Recorridos.registrar(this);   // vuelve a pedir los avisos de movimiento (por si se actualizó la app)
        Avisos.programarRevisionDiaria(this);
        // Primera vez que se abre la app (recién instalada o actualizada): ofrecer el kilometraje automático de una vez
        if (!Recorridos.prefs(this).getBoolean("preguntado", false)) web.postDelayed(this::avisoUbicacion, 1200);

        String ir = getIntent() != null ? getIntent().getStringExtra("ir") : null;
        if (estado == null) web.loadUrl(ir != null ? URL + "#" + ir : URL);
        else web.restoreState(estado);
    }

    // ------------------------------------------------------------------ kilometraje automático al instalar
    // Google exige mostrar este aviso (con este texto) ANTES de pedir la ubicación en segundo plano.
    private static final int PERM_INICIO = 18, PERM_SIEMPRE = 19;

    private android.app.AlertDialog.Builder dialogo() {
        return new android.app.AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setCancelable(false);
    }

    private void avisoUbicacion() {
        if (isFinishing()) return;
        Recorridos.prefs(this).edit().putBoolean("preguntado", true).apply();
        if (Recorridos.activo(this) && Recorridos.tienePermisos(this)) return;
        dialogo().setTitle("📍 Kilometraje automático")
            .setMessage("VehiX recopila datos de ubicación para detectar tus recorridos, medir los kilómetros y actualizar el odómetro automáticamente, "
                + "incluso cuando la app está cerrada o no se está usando.\n\n"
                + "Así no tienes que acordarte de nada: te avisamos a tiempo del cambio de aceite y las piezas.\n\n"
                + "• Las rutas se guardan solo en este teléfono.\n• No compartimos tu ubicación con nadie ni la usamos para publicidad.\n"
                + "• Mientras se mide un recorrido verás una notificación. Puedes desactivarlo cuando quieras en Recorridos.")
            .setPositiveButton("Activar", (d, w) -> {
                Recorridos.prefs(this).edit().putBoolean("activo", true).putBoolean("desactivado", false).apply();
                java.util.ArrayList<String> l = new java.util.ArrayList<>();
                l.add(android.Manifest.permission.ACCESS_FINE_LOCATION); l.add(android.Manifest.permission.ACCESS_COARSE_LOCATION);
                if (Build.VERSION.SDK_INT >= 29) l.add(android.Manifest.permission.ACTIVITY_RECOGNITION);
                if (Build.VERSION.SDK_INT >= 33) l.add("android.permission.POST_NOTIFICATIONS");
                requestPermissions(l.toArray(new String[0]), PERM_INICIO);
            })
            .setNegativeButton("Ahora no", null).show();
    }

    /** Paso 2: la ubicación "Permitir todo el tiempo" (en Android 11+ el sistema abre los ajustes de ubicación de VehiX). */
    private void pedirSiempre() {
        if (Build.VERSION.SDK_INT < 29 || checkSelfPermission(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION) == 0) { listoUbicacion(); return; }
        dialogo().setTitle("Un paso más")
            .setMessage("Para registrar tus recorridos con la app cerrada, en la siguiente pantalla elige \"Permitir todo el tiempo\".")
            .setPositiveButton("Continuar", (d, w) -> requestPermissions(new String[]{android.Manifest.permission.ACCESS_BACKGROUND_LOCATION}, PERM_SIEMPRE))
            .setNegativeButton("Ahora no", null).show();
    }

    /** Paso 3: que el fabricante no apague la medición para ahorrar batería. */
    private void listoUbicacion() {
        Recorridos.registrar(this);
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('vehixperm'))", null);
        android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
            dialogo().setTitle("🔋 Batería")
                .setMessage("Algunos teléfonos apagan la medición para ahorrar batería y se pierden kilómetros. Busca VehiX en la siguiente pantalla y elige \"No optimizar\" o \"Sin restricciones\".")
                .setPositiveButton("Abrir ajustes", (d, w) -> {
                    try { startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (Exception e) { }
                })
                .setNegativeButton("Ahora no", null).show();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (Recorridos.activo(this) && Recorridos.tienePermisos(this)) Recorridos.registrar(this);   // por si dio el permiso desde los ajustes
        // al volver (por ejemplo de los ajustes de permisos) la app revisa permisos y recorridos nuevos
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('vehixvolver'))", null);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String ir = i.getStringExtra("ir");
        if (ir != null && web != null) web.evaluateJavascript("location.hash='" + ir.replaceAll("[^a-z]", "") + "'", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle salida) {
        super.onSaveInstanceState(salida);
        web.saveState(salida);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent datos) {
        super.onActivityResult(codigo, resultado, datos);
        if (codigo == FOTO && elegir != null) {
            elegir.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, datos));
            elegir = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permisos, int[] resultados) {
        super.onRequestPermissionsResult(codigo, permisos, resultados);
        if (codigo == PERM_INICIO) {
            if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == 0) pedirSiempre();
        } else if (codigo == PERM_SIEMPRE) {
            if (Recorridos.tienePermisos(this)) listoUbicacion();
        }
        web.evaluateJavascript("window.dispatchEvent(new Event('vehixperm'))", null);
    }
}
