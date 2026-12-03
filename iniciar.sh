#!/bin/sh
cd "$(dirname "$0")"
echo "Abriendo http://localhost:8000 (Ctrl+C para detener)"
(sleep 1; xdg-open http://localhost:8000 2>/dev/null || open http://localhost:8000) &
python3 -m http.server 8000
