#!/usr/bin/env bash
cd "$(dirname "$0")"
echo "Grapital Rumble başlatılıyor -> http://127.0.0.1:8765"
python3 server.py &
SERVER_PID=$!
sleep 1
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "http://127.0.0.1:8765" >/dev/null 2>&1 &
elif command -v firefox >/dev/null 2>&1; then
  firefox "http://127.0.0.1:8765" >/dev/null 2>&1 &
fi
echo "Durdurmak için CTRL+C tuşlarına bas."
wait $SERVER_PID
