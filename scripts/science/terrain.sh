#!/bin/sh
# Terrain overlays for the Chennai window from Copernicus DEM GLO-30 (run in the GDAL image): terrain.sh <raw-dir> <out-dir>
set -e
cd /tmp
gdalwarp -q -overwrite -t_srs EPSG:3857 -tr 30 30 -r bilinear "$1/dem/dem_utm.tif" d.tif
printf '%s\n' '-5 30 80 150 0' '0 40 95 160 0' '1 44 123 142 200' '5 94 172 130 200' '10 171 211 120 200' '20 240 230 140 200' '40 215 150 80 200' '100 150 90 60 200' '200 240 240 240 200' > ramp.txt
gdaldem color-relief -q -alpha d.tif ramp.txt "$2/terrain-elevation.png" -of PNG
gdaldem hillshade -q -z 6 d.tif "$2/terrain-hillshade.png" -of PNG
rm -f "$2"/terrain-*.aux.xml
gdalinfo -json d.tif | python3 -c "import json,sys;c=json.load(sys.stdin)['wgs84Extent']['coordinates'][0];x=[p[0] for p in c];y=[p[1] for p in c];json.dump({'bounds':[[min(y),min(x)],[max(y),max(x)]],'source':'Copernicus DEM GLO-30 (surface model: includes buildings and trees)','resolutionM':30},open('$2/terrain.json','w'))"
