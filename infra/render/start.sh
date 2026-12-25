#!/bin/sh
# Starts the routing engine beside the app and starts it again if it stops. Without it the app falls back to its main-road engine.
(while true; do /opt/valhalla/valhalla_service /streets/valhalla.json 1; sleep 5; done) &
exec env -u LD_LIBRARY_PATH node --max-old-space-size=256 dist/server.cjs
