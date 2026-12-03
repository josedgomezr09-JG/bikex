@echo off
title Mantenimiento Moto - servidor local
cd /d "%~dp0"
echo Abriendo la app en http://localhost:8000 ...
echo No cierres esta ventana mientras uses la app.
start "" http://localhost:8000
python -m http.server 8000 || py -m http.server 8000
pause
