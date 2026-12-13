package co.vehix.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.google.android.gms.location.ActivityTransition;
import com.google.android.gms.location.ActivityTransitionEvent;
import com.google.android.gms.location.ActivityTransitionResult;
import com.google.android.gms.location.DetectedActivity;

/** Android avisa: "empezó a moverse en vehículo" → se enciende el GPS; "se bajó / quedó quieto" → se prepara el cierre. */
public class Transicion extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (!Recorridos.activo(c)) return;
        if (Recorridos.SALIDA.equals(i.getAction())) {   // salió del parqueo: arranca el GPS ya
            com.google.android.gms.location.GeofencingEvent g = com.google.android.gms.location.GeofencingEvent.fromIntent(i);
            if (g != null && !g.hasError() && g.getGeofenceTransition() == com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_EXIT)
                ServicioRecorrido.iniciar(c, false, true);
            return;
        }
        if (!ActivityTransitionResult.hasResult(i)) return;
        ActivityTransitionResult r = ActivityTransitionResult.extractResult(i);
        if (r == null) return;
        for (ActivityTransitionEvent e : r.getTransitionEvents()) {
            int tipo = e.getActivityType();
            boolean vehiculo = tipo == DetectedActivity.IN_VEHICLE || tipo == DetectedActivity.ON_BICYCLE;
            if (vehiculo && e.getTransitionType() == ActivityTransition.ACTIVITY_TRANSITION_ENTER) {
                ServicioRecorrido.iniciar(c, false);
            } else if ((vehiculo && e.getTransitionType() == ActivityTransition.ACTIVITY_TRANSITION_EXIT)
                    || tipo == DetectedActivity.STILL || tipo == DetectedActivity.WALKING) {
                ServicioRecorrido.posibleFin(c);
            }
        }
    }
}
