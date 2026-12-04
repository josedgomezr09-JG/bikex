package co.vehix.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Notificaciones nativas y revisión diaria (funciona con la app cerrada). */
public class Avisos {
    static final String CANAL = "alertas";
    private static final int FLAG_IMMUTABLE = 0x04000000;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("vehix", Context.MODE_PRIVATE);
    }

    static String hoy() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    static boolean notificacionesActivas(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(nm);
        } catch (Exception e) { return true; }
    }

    /** Canal de notificaciones (Android 8+), creado por reflexión para compilar con la API 23. */
    static void crearCanal(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            Class<?> canal = Class.forName("android.app.NotificationChannel");
            Object ch = canal.getConstructor(String.class, CharSequence.class, int.class)
                .newInstance(CANAL, "Alertas de mantenimiento", 4);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationManager.class.getMethod("createNotificationChannel", canal).invoke(nm, ch);
        } catch (Exception e) { }
    }

    static void mostrar(Context c, String titulo, String texto, String clave) {
        try {
            crearCanal(c);
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                b = (Notification.Builder) Notification.Builder.class
                    .getConstructor(Context.class, String.class).newInstance(c, CANAL);
            } else {
                b = new Notification.Builder(c);
                b.setPriority(Notification.PRIORITY_HIGH);
            }
            Intent abrir = new Intent(c, MainActivity.class);
            abrir.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
            b.setSmallIcon(R.drawable.ic_noti)
                .setColor(0xFF1769FF)
                .setContentTitle(titulo)
                .setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto))
                .setAutoCancel(true)
                .setContentIntent(pi);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(clave.hashCode(), b.build());
            marcarVisto(c, clave);
        } catch (Exception e) { }
    }

    private static void marcarVisto(Context c, String clave) {
        try {
            SharedPreferences p = prefs(c);
            JSONObject vistos = new JSONObject(p.getString("vistos", "{}"));
            vistos.put(clave, hoy());
            p.edit().putString("vistos", vistos.toString()).apply();
        } catch (Exception e) { }
    }

    /** Muestra los avisos cuya fecha ya llegó y que no se mostraron hoy. */
    static void revisar(Context c) {
        try {
            SharedPreferences p = prefs(c);
            JSONArray lista = new JSONArray(p.getString("lista", "[]"));
            JSONObject vistos = new JSONObject(p.getString("vistos", "{}"));
            String hoy = hoy();
            for (int i = 0; i < lista.length(); i++) {
                JSONObject a = lista.getJSONObject(i);
                String clave = a.optString("k"), desde = a.optString("desde", "9999-12-31");
                if (desde.compareTo(hoy) <= 0 && !hoy.equals(vistos.optString(clave))) {
                    mostrar(c, a.optString("t"), a.optString("s"), clave);
                }
            }
        } catch (Exception e) { }
    }

    /** Revisión una vez al día, alrededor de las 9 a. m. */
    static void programarRevisionDiaria(Context c) {
        Intent i = new Intent(c, Alarma.class).setAction("co.vehix.app.REVISAR");
        PendingIntent pi = PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 9);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis()) cal.add(Calendar.DAY_OF_YEAR, 1);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        am.setInexactRepeating(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), AlarmManager.INTERVAL_DAY, pi);
    }
}
