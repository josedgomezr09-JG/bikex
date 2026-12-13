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

    // ------------------------------------------------------------------ recorridos automáticos
    /** {activo, grabando, permisos:{ubicacion, siempre, actividad, notificaciones}, android} */
    @JavascriptInterface
    public String recEstado() {
        try {
            return new org.json.JSONObject().put("activo", Recorridos.activo(act)).put("grabando", ServicioRecorrido.corriendo)
                .put("preguntado", Recorridos.prefs(act).getBoolean("preguntado", false))
                .put("permisos", Recorridos.permisos(act)).put("android", Build.VERSION.SDK_INT)
                .put("km", Math.round(ServicioRecorrido.kmVivo * 10) / 10.0)
                .put("min", ServicioRecorrido.corriendo ? (System.currentTimeMillis() - ServicioRecorrido.inicioVivo) / 60000 : 0).toString();
        } catch (Exception e) { return "{}"; }
    }

    /**
     * Pide el siguiente permiso que falte, en el orden que exige Android:
     * 1) ubicación precisa + actividad física (y notificaciones), 2) ubicación "todo el tiempo" (Android abre sus ajustes).
     * La app web muestra antes el aviso de por qué se pide.
     */
    @JavascriptInterface
    public String recPedirPermiso() {
        org.json.JSONObject p = Recorridos.permisos(act);
        if (!p.optBoolean("ubicacion") || !p.optBoolean("actividad") || !p.optBoolean("notificaciones")) {
            java.util.ArrayList<String> l = new java.util.ArrayList<>();
            if (!p.optBoolean("ubicacion")) { l.add(android.Manifest.permission.ACCESS_FINE_LOCATION); l.add(android.Manifest.permission.ACCESS_COARSE_LOCATION); }
            if (!p.optBoolean("actividad") && Build.VERSION.SDK_INT >= 29) l.add(android.Manifest.permission.ACTIVITY_RECOGNITION);
            if (!p.optBoolean("notificaciones") && Build.VERSION.SDK_INT >= 33) l.add(PERMISO);
            final String[] arr = l.toArray(new String[0]);
            act.runOnUiThread(() -> act.requestPermissions(arr, 8));
            return "pidiendo";
        }
        if (!p.optBoolean("siempre") && Build.VERSION.SDK_INT >= 29) {
            // En Android 11+ el sistema lleva al usuario a los ajustes de ubicación de VehiX para elegir "Permitir todo el tiempo"
            act.runOnUiThread(() -> act.requestPermissions(new String[]{android.Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 9));
            return "ajustes";
        }
        return "listo";
    }

    /** Abre los ajustes de la app (si el usuario negó un permiso y Android ya no deja volver a preguntar). */
    @JavascriptInterface
    public void abrirAjustes() {
        try {
            android.content.Intent i = new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + act.getPackageName()));
            act.startActivity(i);
        } catch (Exception e) { }
    }

    /** Ajustes de batería: para que el fabricante (Samsung, Xiaomi…) no apague la medición con la pantalla apagada. */
    @JavascriptInterface
    public void abrirBateria() {
        try { act.startActivity(new android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
        catch (Exception e) { abrirAjustes(); }
    }

    @JavascriptInterface
    public boolean recActivar(boolean si) {
        Recorridos.prefs(act).edit().putBoolean("activo", si).putBoolean("desactivado", !si).apply();   // "desactivado": lo apagó el usuario
        if (si) { if (!Recorridos.tienePermisos(act)) return false; Recorridos.registrar(act); }
        else Recorridos.quitar(act);
        return true;
    }

    @JavascriptInterface
    public void recConfig(String json) { Recorridos.configurar(act, json); }

    @JavascriptInterface
    public String recPendientes() { return Recorridos.pendientes(act); }

    @JavascriptInterface
    public void recConfirmar(String ids) { Recorridos.confirmar(act, ids); }

    @JavascriptInterface
    public boolean recIniciar() {
        if (!Recorridos.tienePermisosPrimerPlano(act)) return false;
        ServicioRecorrido.iniciar(act, true);
        return true;
    }

    @JavascriptInterface
    public void recTerminar(boolean guardar) { ServicioRecorrido.detener(act, guardar); }

    /** Comparte un archivo creado por la app (por ejemplo el historial en PDF). */
    @JavascriptInterface
    public void compartirArchivo(String base64, String nombre, String mime) {
        try {
            String limpio = nombre.replaceAll("[^0-9A-Za-z._-]", "-");
            java.io.File dir = new java.io.File(act.getCacheDir(), "compartir");
            dir.mkdirs();
            java.io.File f = new java.io.File(dir, limpio);
            java.io.FileOutputStream o = new java.io.FileOutputStream(f);
            o.write(android.util.Base64.decode(base64, android.util.Base64.DEFAULT));
            o.close();
            android.net.Uri u = android.net.Uri.parse("content://" + Archivos.AUTORIDAD + "/" + limpio);
            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_SEND);
            i.setType(mime);
            i.putExtra(android.content.Intent.EXTRA_STREAM, u);
            i.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            android.content.Intent c = android.content.Intent.createChooser(i, "Guardar o enviar " + limpio);
            c.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            act.startActivity(c);
        } catch (Exception e) { }
    }
}
