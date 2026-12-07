#!/bin/bash
# Compila y firma VehiX.apk (Ubuntu: aapt, javac, dalvik-exchange, zipalign, apksigner)
set -e
AJAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf gen obj out && mkdir -p gen obj out
aapt package -f -m -J gen -M AndroidManifest.xml -S res -I $AJAR
javac -nowarn -source 8 -target 8 -bootclasspath $AJAR -d obj $(find gen src -name '*.java') 2>&1 | grep -v "bootstrap\|^warning\|^1 warning\|^Note" || true
dalvik-exchange --dex --output=out/classes.dex obj
aapt package -f -M AndroidManifest.xml -S res -I $AJAR -F out/vehix-unaligned.apk
(cd out && aapt add vehix-unaligned.apk classes.dex >/dev/null)
zipalign -f -p 4 out/vehix-unaligned.apk out/vehix-aligned.apk
apksigner sign --ks vehix-firma.p12 --ks-key-alias vehix --ks-pass file:clave-firma.txt --out out/VehiX.apk out/vehix-aligned.apk
apksigner verify out/VehiX.apk && echo "APK lista: out/VehiX.apk"
