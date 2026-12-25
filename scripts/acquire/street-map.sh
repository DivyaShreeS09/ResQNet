#!/usr/bin/env bash
# Builds the Tamil Nadu street map, the place list and the road-routing files from one OpenStreetMap download (ODbL). Needs Docker, about 5 GB of disk and 4 GB of memory; takes roughly 30 minutes.
#   scripts/acquire/street-map.sh <folder with southern-zone.osm.pbf from https://download.geofabrik.de/asia/india/southern-zone.html> <output folder>
# Then: DATABASE_ADMIN_URL=... node scripts/acquire/import-places.mjs <first folder>/tn-places.geojsonl
#       VALHALLA_DIR=<output folder>/valhalla docker compose --profile streets up -d streets
#       set MAPS_DIR=<output folder> and ROUTING_VALHALLA_URL=http://127.0.0.1:8002
set -euo pipefail
G=${1:?download folder}; M=${2:?output folder}; BOX=76.1,7.9,80.5,13.7; export MSYS_NO_PATHCONV=1; mkdir -p "$M/valhalla" "$M/planetiler"
docker run --rm -v "$G:/d" debian:bookworm-slim sh -ec "
apt-get update -qq && apt-get install -y -qq osmium-tool >/dev/null; cd /d
osmium extract -b $BOX -s complete_ways southern-zone.osm.pbf -o tn.osm.pbf --overwrite --no-progress
osmium tags-filter tn.osm.pbf -o tn-places.osm.pbf --overwrite --no-progress nwr/amenity nwr/shop nwr/healthcare nwr/tourism nwr/leisure nwr/office nwr/emergency n/railway=station,halt nw/public_transport=station nwr/place w/highway nwr/bridge nwr/natural=water nwr/waterway nwr/man_made=water_tower,water_works,wastewater_plant,pumping_station,reservoir_covered,communications_tower nwr/power=substation,plant n/highway=bus_stop nwr/aeroway=aerodrome nwr/telecom nwr/historic nwr/addr:housenumber
osmium export tn-places.osm.pbf -f geojsonseq -x print_record_separator=false -u type_id -o tn-places.geojsonl --overwrite --no-progress"
docker run --rm -v "$G:/d:ro" -v "$M/valhalla:/v" ghcr.io/valhalla/valhalla:latest sh -ec 'cd /v
valhalla_build_config --mjolnir-tile-dir /v/tiles --mjolnir-tile-extract /v/tiles.tar --mjolnir-timezone "" --mjolnir-admin "" > valhalla.json
valhalla_build_tiles -c valhalla.json /d/tn.osm.pbf; valhalla_build_extract -c valhalla.json -v --overwrite'
docker run --rm -e JAVA_TOOL_OPTIONS=-Xmx3500m -v "$G:/d:ro" -v "$M/planetiler:/data" -v "$M:/out" ghcr.io/onthegomap/planetiler:latest --download --osm-path=/d/tn.osm.pbf --bounds=$BOX --languages=en,ta --output=/out/tamilnadu-osm.pmtiles --force --building-merge-z13=false
