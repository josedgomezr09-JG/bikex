package co.vehix.app;  // debe ser el applicationId: el SDK busca esta clase por nombre

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.os.Build;

import com.transistorsoft.locationmanager.adapter.BackgroundGeolocation;
import com.transistorsoft.locationmanager.event.EventName;
import com.transistorsoft.locationmanager.event.HeadlessEvent;
import com.transistorsoft.locationmanager.event.LocationEvent;
import com.transistorsoft.locationmanager.event.MotionChangeEvent;

import org.greenrobot.eventbus.Subscribe;
import org.greenrobot.eventbus.ThreadMode;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Recibe los eventos del motor de ubicación cuando VehiX está CERRADA en Android (en Capacitor no hay JavaScript
 * en ese momento). Sirve para avisar al terminar un recorrido ("Recorrido registrado: 8,6 km · Odómetro: …") y si
 * con esos km ya toca algún cambio ("Ya te toca: Aceite de motor").
 *
 * Los km no se suman aquí: el recorrido queda guardado en la base de datos del SDK y la app lo suma al abrirse.
 * El vehículo, su odómetro y los próximos cambios los deja la app en Preferences ("CapacitorStorage").
 */
public class BackgroundGeolocationHeadlessTask {
    private static final String CANAL = "vehix_recorridos";
    private static final double MIN_KM = 0.3, VEL_MOTOR_MS = 20 / 3.6;

    @Subscribe(threadMode = ThreadMode.MAIN)
    public void onHeadlessTask(HeadlessEvent event) {
        Context c = event.getContext();
        SharedPreferences p = c.getSharedPreferences("vehix-headless", Context.MODE_PRIVATE);
        try {
            switch (event.getName()) {
                case EventName.MOTIONCHANGE: {
                    MotionChangeEvent mc = event.getMotionChangeEvent();
                    BackgroundGeolocation bg = BackgroundGeolocation.getInstance(c);
                    double odo = bg.getOdometer();
                    if (mc.getIsMoving()) {
                        p.edit().putFloat("odoInicio", (float) odo).putFloat("vmax", 0f).putLong("inicio", System.currentTimeMillis()).putBoolean("enCurso", true).apply();
                    } else if (p.getBoolean("enCurso", false)) {
                        double km = Math.max(0, (odo - p.getFloat("odoInicio", (float) odo)) / 1000.0);
                        double vmax = p.getFloat("vmax", 0f);
                        Location l = mc.getLocation();
                        if (l != null && l.hasSpeed()) vmax = Math.max(vmax, l.getSpeed());
                        p.edit().putBoolean("enCurso", false).apply();
                        if (km >= MIN_KM && vmax >= VEL_MOTOR_MS) terminoRecorrido(c, p, km);
                    }
                    break;
                }
                case EventName.LOCATION: {
                    if (!p.getBoolean("enCurso", false)) break;
                    LocationEvent le = event.getLocationEvent();
                    JSONObject j = le.toJson();
                    JSONObject co = j.optJSONObject("coords");
                    if (co != null) {
                        double v = co.optDouble("speed", -1), acc = co.optDouble("accuracy", 99);
                        if (v > 0 && v < 70 && acc <= 30 && v > p.getFloat("vmax", 0f)) p.edit().putFloat("vmax", (float) v).apply();
                    }
                    break;
                }
                default:
                    break;
            }
        } catch (Exception e) { /* nunca romper el servicio de ubicación por una notificación */ }
    }

    /** Notifica el recorrido y, si con esos km se alcanzó algún cambio, lo avisa también. */
    private void terminoRecorrido(Context c, SharedPreferences p, double km) {
        JSONObject cfg = config(c);
        String cfgTxt = cfg.toString();
        // km de recorridos avisados desde que la app guardó por última vez el odómetro (aún no sumados por la app)
        if (!cfgTxt.equals(p.getString("cfgVisto", ""))) p.edit().putString("cfgVisto", cfgTxt).putFloat("acumulado", 0f).apply();
        double factor = cfg.optDouble("factor", 1), kmAj = km * factor;
        double antes = cfg.optDouble("odo", 0) + p.getFloat("acumulado", 0f), despues = antes + kmAj;
        p.edit().putFloat("acumulado", (float) (p.getFloat("acumulado", 0f) + kmAj)).apply();

        String nombre = cfg.optString("nombre", "Tu vehículo");
        String odo = cfg.has("odo") ? " · Odómetro: " + miles(despues) + " km" : "";
        mostrar(c, "Recorrido registrado: " + String.format(Locale.US, "%.1f", kmAj).replace('.', ',') + " km",
            nombre + odo + ". Toca para verlo.", (int) (System.currentTimeMillis() % 100000) + 5000);

        // ¿ya toca algún cambio?
        JSONArray px = cfg.optJSONArray("proximos");
        if (px == null || !cfg.has("odo")) return;
        Set<String> ya = new HashSet<>(p.getStringSet("avisados", new HashSet<>()));
        for (int i = 0; i < px.length(); i++) {
            JSONObject o = px.optJSONObject(i);
            if (o == null) continue;
            double kmCambio = o.optDouble("km", -1);
            String clave = o.optString("n") + "|" + Math.round(kmCambio);
            if (kmCambio > antes && kmCambio <= despues && !ya.contains(clave)) {
                ya.add(clave);
                mostrar(c, "Ya te toca: " + o.optString("n"), "Llegaste a " + miles(kmCambio) + " km en " + nombre + ". Toca para ver tus alertas.", clave.hashCode() & 0x7fffffff);
            }
        }
        p.edit().putStringSet("avisados", ya).apply();
    }

    private static JSONObject config(Context c) {
        try { return new JSONObject(c.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("vehix-rec-config", "{}")); }
        catch (Exception e) { return new JSONObject(); }
    }

    private static String miles(double v) { return String.format(Locale.US, "%,d", Math.round(v)).replace(',', '.'); }

    private static void mostrar(Context c, String titulo, String texto, int id) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CANAL, "Recorridos y mantenimiento", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Avisos de recorridos registrados y cambios que ya tocan");
            nm.createNotificationChannel(ch);
        }
        Intent abrir = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CANAL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_noti).setColor(0xFF1769FF).setContentTitle(titulo).setContentText(texto)
            .setStyle(new Notification.BigTextStyle().bigText(texto)).setAutoCancel(true).setContentIntent(pi);
        try { nm.notify(id, b.build()); } catch (Exception e) { }
    }
}
