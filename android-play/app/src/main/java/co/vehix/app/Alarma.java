package co.vehix.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Se activa cada día (y al reiniciar el teléfono) para revisar los avisos pendientes. */
public class Alarma extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(i.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) {   // reinicio o actualización de la app
            Avisos.programarRevisionDiaria(c);
            Recorridos.registrar(c);   // tras reiniciar el teléfono, Android olvida los avisos de movimiento
        }
        Avisos.revisar(c);
    }
}
