package co.vehix.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** VehiX para Android: abre la app web (con sus datos guardados en este teléfono) a pantalla completa. */
public class MainActivity extends Activity {
    static final String HOST = "josedgomezr09-jg.github.io";
    static final String URL = "https://" + HOST + "/bikex/";
    static final String SIN_RED = "<!DOCTYPE html><html lang='es'><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
        + "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05070b;color:#eef2f8;font:17px system-ui,sans-serif;text-align:center;padding:24px}"
        + "a{display:inline-block;margin-top:18px;background:#1769ff;color:#fff;border-radius:12px;padding:14px 26px;text-decoration:none;font-weight:700}</style></head>"
        + "<body><div><h2>Sin conexión</h2><p>La primera vez VehiX necesita internet para cargar.<br>Después funciona también sin conexión.</p>"
        + "<a href='" + URL + "'>Reintentar</a></div></body></html>";

    private WebView web;
    private ValueCallback<Uri[]> elegir;
    static final int FOTO = 7;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        getWindow().setStatusBarColor(Color.rgb(5, 7, 11));
        getWindow().setNavigationBarColor(Color.rgb(5, 7, 11));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 7, 11));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " VehiXAndroid/1");

        web.addJavascriptInterface(new Puente(this), "VehiXNative");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (elegir != null) elegir.onReceiveValue(null);
                elegir = cb;
                try { startActivityForResult(Intent.createChooser(p.createIntent(), "Foto de la factura"), FOTO); }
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

        Avisos.crearCanal(this);
        Avisos.programarRevisionDiaria(this);

        if (estado == null) web.loadUrl(URL);
        else web.restoreState(estado);
    }

    @Override
    protected void onSaveInstanceState(Bundle salida) {
        super.onSaveInstanceState(salida);
        web.saveState(salida);
    }

    @Override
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
        web.evaluateJavascript("window.dispatchEvent(new Event('vehixperm'))", null);
    }
}
