package co.vehix.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import com.google.android.gms.location.ActivityRecognition;
import com.google.android.gms.location.ActivityTransition;
import com.google.android.gms.location.ActivityTransitionRequest;
import com.google.android.gms.location.DetectedActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Recorridos automáticos: Android avisa cuando el usuario empieza a moverse en un vehículo
 * (Activity Recognition) y entonces se enciende el GPS para medir el recorrido.
 * Los recorridos terminados quedan en "pendientes" hasta que la app web los suma al odómetro.
 */
public class Recorridos {
    static final String ACCION = "co.vehix.app.TRANSICION";
    private static final int FLAG_MUTABLE = 0x02000000;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("vehix-rec", Context.MODE_PRIVATE); }

    static boolean activo(Context c) { return prefs(c).getBoolean("activo", false); }

    static boolean tienePermisos(Context c) {
        if (c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != 0) return false;
        if (Build.VERSION.SDK_INT >= 29) {
            if (c.checkSelfPermission(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION) != 0) return false;
            if (c.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) != 0) return false;
        }
        return true;
    }

    /** Para medir un recorrido iniciado a mano basta la ubicación "mientras se usa la app". */
    static boolean tienePermisosPrimerPlano(Context c) {
        return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == 0;
    }

    /** Estado de cada permiso, para que la app web muestre qué falta. */
    static JSONObject permisos(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("ubicacion", c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == 0);
            o.put("siempre", Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(android.Manifest.permission.ACCESS_BACKGROUND_LOCATION) == 0);
            o.put("actividad", Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(android.Manifest.permission.ACTIVITY_RECOGNITION) == 0);
            o.put("notificaciones", Build.VERSION.SDK_INT < 33 || c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0);
        } catch (Exception e) { }
        return o;
    }

    // ---------------------------------------------------------- recorrido en curso (por si Android cierra el servicio)
    static void guardarEnCurso(Context c, JSONObject r) {
        if (r == null) prefs(c).edit().remove("enCurso").apply();
        else prefs(c).edit().putString("enCurso", r.toString()).apply();
    }

    /** Si quedó un recorrido a medias (teléfono apagado, Android cerró el servicio), se guarda como terminado. */
    static void recuperarInterrumpido(Context c) {
        try {
            String s = prefs(c).getString("enCurso", null);
            if (s == null) return;
            JSONObject r = new JSONObject(s);
            guardarEnCurso(c, null);
            if (r.optDouble("km", 0) >= config(c).optDouble("minKm", 0.3) && (r.optBoolean("manual") || r.optDouble("vmax", 0) >= 20)) agregarPendiente(c, r);
        } catch (Exception e) { }
    }

    private static PendingIntent pi(Context c) {
        Intent i = new Intent(c, Transicion.class).setAction(ACCION);
        // La transición llega con datos añadidos por Google Play Services: necesita un PendingIntent mutable
        int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(c, 21, i, f);
    }

    /** Pide a Android que avise al entrar o salir de un vehículo (carro o moto; la moto a veces se detecta como bicicleta). */
    @SuppressWarnings("MissingPermission")
    static void registrar(Context c) {
        if (!activo(c) || !tienePermisos(c)) return;
        List<ActivityTransition> t = new ArrayList<>();
        for (int tipo : new int[]{DetectedActivity.IN_VEHICLE, DetectedActivity.ON_BICYCLE}) {
            t.add(new ActivityTransition.Builder().setActivityType(tipo).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build());
            t.add(new ActivityTransition.Builder().setActivityType(tipo).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_EXIT).build());
        }
        t.add(new ActivityTransition.Builder().setActivityType(DetectedActivity.STILL).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build());
        t.add(new ActivityTransition.Builder().setActivityType(DetectedActivity.WALKING).setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER).build());
        try { ActivityRecognition.getClient(c).requestActivityTransitionUpdates(new ActivityTransitionRequest(t), pi(c)); }
        catch (Exception e) { }
    }

    @SuppressWarnings("MissingPermission")
    static void quitar(Context c) {
        try { ActivityRecognition.getClient(c).removeActivityTransitionUpdates(pi(c)); } catch (Exception e) { }
        ServicioRecorrido.detener(c, false);
    }

    // ---------------------------------------------------------- configuración que manda la app web
    /** {veh, nombre, odo, factor, minKm}: vehículo al que van los recorridos y su odómetro, para mostrarlo en la notificación. */
    static void configurar(Context c, String json) { prefs(c).edit().putString("config", json).apply(); }

    static JSONObject config(Context c) {
        try { return new JSONObject(prefs(c).getString("config", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    // ---------------------------------------------------------- recorridos terminados
    static synchronized void agregarPendiente(Context c, JSONObject r) {
        try {
            JSONArray a = new JSONArray(prefs(c).getString("pendientes", "[]"));
            a.put(r);
            prefs(c).edit().putString("pendientes", a.toString()).apply();
            // el odómetro "espejo" sube para que la notificación muestre el número nuevo aunque la app esté cerrada
            JSONObject cf = config(c);
            if (cf.has("odo")) {
                cf.put("odo", cf.optDouble("odo", 0) + r.optDouble("km", 0) * cf.optDouble("factor", 1));
                configurar(c, cf.toString());
            }
        } catch (Exception e) { }
    }

    static synchronized String pendientes(Context c) { return prefs(c).getString("pendientes", "[]"); }

    /** La app web ya los guardó: se borran de aquí. */
    static synchronized void confirmar(Context c, String idsJson) {
        try {
            JSONArray ids = new JSONArray(idsJson), a = new JSONArray(prefs(c).getString("pendientes", "[]")), quedan = new JSONArray();
            java.util.HashSet<String> borrar = new java.util.HashSet<>();
            for (int i = 0; i < ids.length(); i++) borrar.add(ids.getString(i));
            for (int i = 0; i < a.length(); i++) if (!borrar.contains(a.getJSONObject(i).optString("id"))) quedan.put(a.getJSONObject(i));
            prefs(c).edit().putString("pendientes", quedan.toString()).apply();
        } catch (Exception e) { }
    }
}
