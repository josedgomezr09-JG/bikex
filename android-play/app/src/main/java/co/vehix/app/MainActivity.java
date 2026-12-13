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
    private android.webkit.PermissionRequest camaraPendiente;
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

            /** Cámara para grabar la vuelta 360°: solo para la página de VehiX y solo la cámara (nunca el micrófono). */
            @Override
            public void onPermissionRequest(final android.webkit.PermissionRequest r) {
                runOnUiThread(() -> {
                    boolean cam = false;
                    for (String s : r.getResources()) if (android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(s)) cam = true;
                    if (r.getOrigin() == null || !HOST.equals(r.getOrigin().getHost()) || !cam) { r.deny(); return; }
                    if (checkSelfPermission(android.Manifest.permission.CAMERA) == 0) r.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    else { camaraPendiente = r; requestPermissions(new String[]{android.Manifest.permission.CAMERA}, 12); }
                });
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

        String ir = getIntent() != null ? getIntent().getStringExtra("ir") : null;
        if (estado == null) web.loadUrl(ir != null ? URL + "#" + ir : URL);
        else web.restoreState(estado);
    }

    @Override
    protected void onResume() {
        super.onResume();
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
        if (codigo == 12 && camaraPendiente != null) {
            if (resultados.length > 0 && resultados[0] == 0) camaraPendiente.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else camaraPendiente.deny();
            camaraPendiente = null;
        }
        web.evaluateJavascript("window.dispatchEvent(new Event('vehixperm'))", null);
    }
}
