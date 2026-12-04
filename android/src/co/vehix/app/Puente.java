package co.vehix.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.JavascriptInterface;

/** Funciones que la app web puede llamar como window.VehiXNative.* */
public class Puente {
    private static final String PERMISO = "android.permission.POST_NOTIFICATIONS";
    private final Activity act;

    Puente(Activity act) { this.act = act; }

    @JavascriptInterface
    public String estado() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (act.checkSelfPermission(PERMISO) == 0) return "granted";
            return Avisos.prefs(act).getBoolean("pidio", false) ? "denied" : "default";
        }
        return Avisos.notificacionesActivas(act) ? "granted" : "denied";
    }

    @JavascriptInterface
    public String permitir() {
        if (Build.VERSION.SDK_INT >= 33 && act.checkSelfPermission(PERMISO) != 0) {
            SharedPreferences p = Avisos.prefs(act);
            boolean pidio = p.getBoolean("pidio", false);
            if (pidio && !act.shouldShowRequestPermissionRationale(PERMISO)) return "denied";
            p.edit().putBoolean("pidio", true).apply();
            act.runOnUiThread(new Runnable() {
                public void run() { act.requestPermissions(new String[]{PERMISO}, 7); }
            });
            return "default";
        }
        return estado();
    }

    @JavascriptInterface
    public void notify(String titulo, String texto, String clave) {
        Avisos.mostrar(act, titulo, texto, clave);
    }

    @JavascriptInterface
    public void programar(String listaJson) {
        Avisos.prefs(act).edit().putString("lista", listaJson).apply();
    }
}
