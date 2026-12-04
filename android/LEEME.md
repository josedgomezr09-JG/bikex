# VehiX para Android (APK)

App nativa mínima que abre VehiX (https://josedgomezr09-jg.github.io/bikex/) a pantalla completa.
Los datos se guardan en cada teléfono. Agrega avisos nativos con revisión diaria (~9 a. m.), también con la app cerrada.

Compilar (Ubuntu): paquetes `aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange`, luego
`aapt package -m` → `javac -source 8 -target 8 -bootclasspath android.jar` → `dalvik-exchange --dex` → `aapt package` + `aapt add classes.dex` → `zipalign` → `apksigner sign`.

La llave de firma (`vehix-firma.p12`) NO va en este repositorio: se necesita la misma llave para publicar actualizaciones de la APK.
