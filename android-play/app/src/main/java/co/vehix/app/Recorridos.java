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
import com.google.android.gms.location.LocationServices;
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
    static final String SALIDA = "co.vehix.app.SALIDA";       // salió del sitio donde quedó parqueado (geocerca)
    private static final float RADIO_PARQUEO = 150f;
    private static final int FLAG_MUTABLE = 0x02000000;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("vehix-rec", Context.MODE_PRIVATE); }

    /**
     * Activo si el usuario lo activó, o si dio el permiso de ubicación (aunque haya sido desde los ajustes del teléfono),
     * salvo que lo haya desactivado él mismo en VehiX.
     */
    static boolean activo(Context c) {
        SharedPreferences p = prefs(c);
        if (p.getBoolean("desactivado", false)) return false;
        return p.getBoolean("activo", false) || tienePermisos(c);
    }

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
            android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE);
            o.put("bateria", pm == null || pm.isIgnoringBatteryOptimizations(c.getPackageName()));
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
        parqueoInicial(c);
    }

    @SuppressWarnings("MissingPermission")
    static void quitar(Context c) {
        try { ActivityRecognition.getClient(c).removeActivityTransitionUpdates(pi(c)); } catch (Exception e) { }
        try { LocationServices.getGeofencingClient(c).removeGeofences(piSalida(c)); } catch (Exception e) { }
        ServicioRecorrido.detener(c, false);
    }

    // ---------------------------------------------------------- parqueo (como Life360)
    // Donde termina un recorrido se pone una geocerca de 150 m. Al salir de ella, Android avisa al instante y el GPS
    // arranca sin esperar a que la detección de actividad se dé cuenta (que puede tardar 1–3 minutos).
    private static PendingIntent piSalida(Context c) {
        Intent i = new Intent(c, Transicion.class).setAction(SALIDA);
        int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? FLAG_MUTABLE : 0);
        return PendingIntent.getBroadcast(c, 22, i, f);
    }

    @SuppressWarnings("MissingPermission")
    static void ponerParqueo(Context c, double lat, double lng) {
        prefs(c).edit().putString("parqueo", lat + "," + lng + "," + System.currentTimeMillis()).apply();
        if (!activo(c) || !tienePermisos(c)) return;
        try {
            com.google.android.gms.location.Geofence g = new com.google.android.gms.location.Geofence.Builder()
                .setRequestId("parqueo").setCircularRegion(lat, lng, RADIO_PARQUEO)
                .setExpirationDuration(com.google.android.gms.location.Geofence.NEVER_EXPIRE)
                .setTransitionTypes(com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_EXIT).build();
            com.google.android.gms.location.GeofencingRequest req = new com.google.android.gms.location.GeofencingRequest.Builder()
                .setInitialTrigger(0).addGeofence(g).build();
            LocationServices.getGeofencingClient(c).addGeofences(req, piSalida(c));
        } catch (Exception e) { }
    }

    /** [lat, lng, cuándo] del último parqueo, o null. */
    static double[] parqueo(Context c) {
        try {
            String[] p = prefs(c).getString("parqueo", "").split(",");
            return p.length == 3 ? new double[]{Double.parseDouble(p[0]), Double.parseDouble(p[1]), Double.parseDouble(p[2])} : null;
        } catch (Exception e) { return null; }
    }

    /** Al activar: si todavía no hay parqueo, se usa la última ubicación conocida. */
    @SuppressWarnings("MissingPermission")
    static void parqueoInicial(Context c) {
        if (parqueo(c) != null) { double[] p = parqueo(c); ponerParqueo(c, p[0], p[1]); return; }
        try {
            LocationServices.getFusedLocationProviderClient(c).getLastLocation().addOnSuccessListener(l -> { if (l != null) ponerParqueo(c, l.getLatitude(), l.getLongitude()); });
        } catch (Exception e) { }
    }

    // ---------------------------------------------------------- avisos de mantenimiento al terminar un recorrido
    /** Si con los km del recorrido se pasó el kilometraje de algún cambio, avisa enseguida ("Ya te toca: Aceite de motor"). */
    static void avisarMantenimiento(Context c, double odoAntes, double odoDespues) {
        try {
            JSONArray px = config(c).optJSONArray("proximos");
            if (px == null) return;
            java.util.Set<String> ya = new java.util.HashSet<>(prefs(c).getStringSet("avisados", new java.util.HashSet<>()));
            for (int i = 0; i < px.length(); i++) {
                JSONObject o = px.getJSONObject(i);
                double km = o.optDouble("km", -1);
                String clave = o.optString("n") + "|" + Math.round(km);
                if (km > odoAntes && km <= odoDespues && !ya.contains(clave)) {
                    ya.add(clave);
                    Avisos.mostrar(c, "Ya te toca: " + o.optString("n"), "Llegaste a " + String.format(java.util.Locale.US, "%,d", Math.round(km)).replace(',', '.')
                        + " km en " + config(c).optString("nombre", "tu vehículo") + ". Toca para ver tus alertas.", "mant-" + clave);
                }
            }
            prefs(c).edit().putStringSet("avisados", ya).apply();
        } catch (Exception e) { }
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
                double antes = cf.optDouble("odo", 0), despues = antes + r.optDouble("km", 0) * cf.optDouble("factor", 1);
                cf.put("odo", despues);
                configurar(c, cf.toString());
                avisarMantenimiento(c, antes, despues);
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
