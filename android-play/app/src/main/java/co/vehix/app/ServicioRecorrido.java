package co.vehix.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Mide un recorrido con el GPS mientras dura. Se muestra una notificación fija ("Registrando recorrido")
 * como exige Android para usar la ubicación en segundo plano.
 *
 * Filtro del GPS (para que el kilometraje salga parecido al del tablero):
 *  - descarta lecturas con precisión peor que 25 m,
 *  - descarta saltos imposibles (más de 250 km/h entre dos lecturas),
 *  - no suma el "temblor" del GPS cuando el vehículo está quieto (semáforos, trancones).
 */
public class ServicioRecorrido extends Service {
    static final String CANAL = "recorridos";
    static final int NOTI = 4471;
    private static final int FLAG_IMMUTABLE = 0x04000000;
    private static final long QUIETO_FIN = 4 * 60_000L;       // 4 min sin moverse = terminó
    private static final long QUIETO_FIN_RAPIDO = 2 * 60_000L; // si Android ya dijo que se bajó del vehículo
    private static final long FALSA_ALARMA = 3 * 60_000L;     // arrancó solo pero nunca se movió

    static volatile boolean corriendo = false;
    static volatile double kmVivo = 0;      // para mostrar el recorrido en curso dentro de la app
    static volatile long inicioVivo = 0;
    private static final double RECUPERAR_MAX = 800;   // m: lo que se alcanza a recorrer antes de que el GPS dé la primera lectura

    private FusedLocationProviderClient gps;
    private LocationCallback cb;
    private final Handler h = new Handler(Looper.getMainLooper());
    private Location ultimo, ancla;
    private double metros = 0, vmax = 0;
    private long inicio, ultimoMov, tMovimiento = 0, tPrevio = 0;
    private boolean manual = false, finRapido = false, terminado = false, desdeParqueo = false;
    private JSONArray ruta = new JSONArray();
    private Location ultimoRuta;

    // ------------------------------------------------------------------ controles
    static void iniciar(Context c, boolean manual) { iniciar(c, manual, false); }

    static void iniciar(Context c, boolean manual, boolean desdeParqueo) {
        if (corriendo) return;
        Intent i = new Intent(c, ServicioRecorrido.class).setAction("iniciar").putExtra("manual", manual).putExtra("parqueo", desdeParqueo);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { /* Android no dejó iniciarlo desde segundo plano: se intentará en la próxima transición */ }
    }

    static void posibleFin(Context c) {
        if (!corriendo) return;
        try { c.startService(new Intent(c, ServicioRecorrido.class).setAction("posibleFin")); } catch (Exception e) { }
    }

    static void detener(Context c, boolean guardar) {
        if (!corriendo) return;
        try { c.startService(new Intent(c, ServicioRecorrido.class).setAction(guardar ? "terminar" : "cancelar")); } catch (Exception e) { }
    }

    // ------------------------------------------------------------------ ciclo de vida
    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        String a = i != null && i.getAction() != null ? i.getAction() : "iniciar";
        if ("posibleFin".equals(a)) { finRapido = true; return START_NOT_STICKY; }
        if ("terminar".equals(a)) { terminar(true); return START_NOT_STICKY; }
        if ("cancelar".equals(a)) { terminar(false); return START_NOT_STICKY; }
        if (corriendo) return START_NOT_STICKY;
        manual = i != null && i.getBooleanExtra("manual", false);
        desdeParqueo = i != null && i.getBooleanExtra("parqueo", false);
        if (!Recorridos.tienePermisosPrimerPlano(this)) { stopSelf(); return START_NOT_STICKY; }
        canal(this);
        Notification n = notificacion("Registrando recorrido…", "VehiX está midiendo los kilómetros con el GPS.");
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTI, n);
        } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        corriendo = true;
        Recorridos.recuperarInterrumpido(this);
        inicio = ultimoMov = inicioVivo = System.currentTimeMillis();
        kmVivo = 0;
        empezarGPS();
        h.postDelayed(revisar, 30_000);
        return START_NOT_STICKY;
    }

    @SuppressWarnings("MissingPermission")
    private void empezarGPS() {
        gps = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 2000)
            .setMinUpdateIntervalMillis(1000).setMinUpdateDistanceMeters(0).build();
        cb = new LocationCallback() {
            @Override public void onLocationResult(LocationResult r) { for (Location l : r.getLocations()) punto(l); }
        };
        try { gps.requestLocationUpdates(req, cb, Looper.getMainLooper()); } catch (Exception e) { terminar(false); }
    }

    private void punto(Location l) {
        if (terminado || !l.hasAccuracy() || l.getAccuracy() > 25) return;
        long t = l.getTime() > 0 ? l.getTime() : System.currentTimeMillis();
        if (ultimo == null) {
            // arrancó al salir del parqueo: se suma el tramo desde donde estaba parqueado hasta la primera lectura buena
            double[] p = desdeParqueo ? Recorridos.parqueo(this) : null;
            if (p != null) {
                float[] d = new float[1];
                Location.distanceBetween(p[0], p[1], l.getLatitude(), l.getLongitude(), d);
                if (d[0] > 20 && d[0] < RECUPERAR_MAX) {
                    metros += d[0];
                    try { ruta.put(new JSONArray().put(redondo(p[0])).put(redondo(p[1]))); } catch (Exception e) { }
                }
            }
            ultimo = ancla = l; tPrevio = t; guardarRuta(l, true); kmVivo = metros / 1000; return;
        }
        double d = ultimo.distanceTo(l), dt = Math.max(0.5, (t - ultimo.getTime()) / 1000.0);
        if (d / dt > 70) return;                                           // salto imposible
        float vel = l.hasSpeed() ? l.getSpeed() : (float) (d / dt);
        boolean quieto = vel < 1.2f && d < Math.max(8, l.getAccuracy());  // temblor del GPS estando quieto
        if (!quieto) {
            metros += d;
            kmVivo = metros / 1000;
            ultimo = l;
            if (vel > 2f) tMovimiento += Math.min(15_000, t - tPrevio);
            if (vel < 70f && vel > vmax) vmax = vel;
            guardarRuta(l, false);
        }
        tPrevio = t;
        if (vel > 2f || ancla.distanceTo(l) > 40) { ultimoMov = System.currentTimeMillis(); ancla = l; }
    }

    private void guardarRuta(Location l, boolean forzar) {
        if (!forzar && ultimoRuta != null && ultimoRuta.distanceTo(l) < 25) return;
        if (ruta.length() >= 3000) return;
        try { ruta.put(new JSONArray().put(redondo(l.getLatitude())).put(redondo(l.getLongitude()))); } catch (Exception e) { }
        ultimoRuta = l;
    }

    private static double redondo(double v) { return Math.round(v * 1e5) / 1e5; }

    private final Runnable revisar = new Runnable() {
        public void run() {
            if (terminado) return;
            long ahora = System.currentTimeMillis(), quieto = ahora - ultimoMov;
            if (!manual && metros < 150 && ahora - inicio > FALSA_ALARMA) { terminar(false); return; }
            if (quieto > (finRapido ? QUIETO_FIN_RAPIDO : (manual ? 3 * QUIETO_FIN : QUIETO_FIN))) { terminar(true); return; }
            actualizarNotificacion();
            Recorridos.guardarEnCurso(ServicioRecorrido.this, datos(false));
            h.postDelayed(this, 30_000);
        }
    };

    private void actualizarNotificacion() {
        long min = (System.currentTimeMillis() - inicio) / 60_000;
        String txt = String.format(Locale.US, "%.1f km · %d min", metros / 1000, min).replace('.', ',');
        try { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTI, notificacion("Registrando recorrido", txt)); } catch (Exception e) { }
    }

    JSONObject datos(boolean terminado) {
        JSONObject r = new JSONObject();
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US);
            double horas = Math.max(tMovimiento, 60_000) / 3_600_000.0, km = metros / 1000;
            r.put("id", "r" + inicio).put("ini", f.format(new Date(inicio))).put("fin", f.format(new Date(terminado ? ultimoMov : System.currentTimeMillis())))
                .put("km", Math.round(km * 100) / 100.0).put("vmax", Math.round(vmax * 3.6)).put("vprom", Math.round(km / horas))
                .put("min", Math.round((ultimoMov - inicio) / 60_000.0)).put("manual", manual).put("ruta", ruta);
        } catch (Exception e) { }
        return r;
    }

    private void terminar(boolean guardar) {
        if (terminado) return;
        terminado = true;
        h.removeCallbacksAndMessages(null);
        try { if (gps != null && cb != null) gps.removeLocationUpdates(cb); } catch (Exception e) { }
        JSONObject r = datos(true);
        Recorridos.guardarEnCurso(this, null);
        double km = r.optDouble("km", 0), minKm = Recorridos.config(this).optDouble("minKm", 0.3);
        // a pie o en bicicleta no cuenta: un vehículo con motor pasa de 20 km/h en algún momento
        boolean vale = guardar && km >= minKm && (manual || r.optDouble("vmax", 0) >= 20);
        if (vale && ultimo != null) Recorridos.ponerParqueo(this, ultimo.getLatitude(), ultimo.getLongitude());   // aquí quedó parqueado
        if (vale) {
            Recorridos.agregarPendiente(this, r);
            JSONObject cf = Recorridos.config(this);
            String nombre = cf.optString("nombre", "tu vehículo");
            String odo = cf.has("odo") ? " · Odómetro: " + String.format(Locale.US, "%,d", Math.round(cf.optDouble("odo"))).replace(',', '.') + " km" : "";
            Avisos.mostrar(this, "Recorrido registrado: " + String.format(Locale.US, "%.1f", km).replace('.', ',') + " km",
                nombre + odo + ". Toca para verlo.", "rec-" + r.optString("id"));
            MainActivity.avisarWeb("vehixrecorrido");
        }
        corriendo = false;
        stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() {
        if (!terminado && corriendo) {   // Android cerró el servicio: se guarda lo que se alcanzó a medir
            terminado = true;
            try { if (gps != null && cb != null) gps.removeLocationUpdates(cb); } catch (Exception e) { }
            JSONObject r = datos(true);
            if (r.optDouble("km", 0) >= Recorridos.config(this).optDouble("minKm", 0.3)) Recorridos.agregarPendiente(this, r);
            Recorridos.guardarEnCurso(this, null);
        }
        corriendo = false;
        h.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }

    // ------------------------------------------------------------------ notificación fija
    static void canal(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel ch = new NotificationChannel(CANAL, "Recorridos en curso", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Se muestra mientras VehiX mide un recorrido con el GPS");
        ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
    }

    private Notification notificacion(String titulo, String texto) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("ir", "recorridos");
        PendingIntent pa = PendingIntent.getActivity(this, 31, abrir, PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
        PendingIntent pt = PendingIntent.getService(this, 32, new Intent(this, ServicioRecorrido.class).setAction("terminar"), PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
        PendingIntent pc = PendingIntent.getService(this, 33, new Intent(this, ServicioRecorrido.class).setAction("cancelar"), PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
        b.setSmallIcon(R.drawable.ic_noti).setColor(0xFF1769FF).setContentTitle(titulo).setContentText(texto)
            .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(pa)
            .addAction(new Notification.Action.Builder(null, "Terminar", pt).build())
            .addAction(new Notification.Action.Builder(null, "No es un recorrido", pc).build());
        return b.build();
    }
}
