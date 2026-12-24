"""Open-water area of Chennai's supply reservoirs from Sentinel-2 (May 2018, May 2019, June 2019: the 2019 water crisis).

s2_reservoirs.py <raw-dir> <out-dir>    Reservoir outlines come from OpenStreetMap (non-government) and bound where water is counted.
Water = MNDWI (green, short-wave infrared) > 0, a published standard index. Surface AREA only: volume/storage is not derived.
"""
import json, os, sys
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions()
RAW, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
DATES = ['20180511', '20190511', '20190615']
NAMES = {'Chembarambakkam': ['chembarambakkam'], 'Red Hills (Puzhal)': ['red hills', 'puzhal'], 'Poondi': ['poondi', 'sathyamoorthy', 'sathyamurthy'], 'Cholavaram': ['cholavaram', 'sholavaram']}

def read(p): ds = gdal.Open(p); return ds.GetRasterBand(1).ReadAsArray(), ds.GetGeoTransform(), ds.GetProjection()
def ring(g): return '(' + ','.join(f"{p['lon']} {p['lat']}" for p in g) + ')'

osm = json.load(open(f'{RAW}/osm/waterbodies.json', encoding='utf8'))['elements']
def wkt(e):
    if e['type'] == 'way' and e['geometry'][0] == e['geometry'][-1]: return f"POLYGON({ring(e['geometry'])})"
    if e['type'] == 'relation':
        ml = ogr.Geometry(ogr.wkbMultiLineString)
        for m in e['members']:
            if m.get('role') == 'outer' and m.get('geometry'): ml.AddGeometry(ogr.CreateGeometryFromWkt('LINESTRING' + ring(m['geometry'])))
        try: return ogr.BuildPolygonFromEdges(ml, 0, 1, 1e-6).ExportToWkt()
        except RuntimeError: return None
found = {}
for e in osm:
    n = ' '.join(str(e.get('tags', {}).get(k, '')) for k in ('name', 'name:en', 'alt_name')).lower()
    for label, keys in NAMES.items():
        if any(k in n for k in keys):
            w = wkt(e)
            if w:
                g = ogr.CreateGeometryFromWkt(w)
                if g and (label not in found or g.GetArea() > found[label][0].GetArea()): found[label] = (g, f"{e['type']}/{e['id']}", e['tags'].get('name'))

_, geo, prj = read(f'{RAW}/s2/{DATES[0]}-B03.tif'); ds0 = gdal.Open(f'{RAW}/s2/{DATES[0]}-B03.tif'); w, h = ds0.RasterXSize, ds0.RasterYSize
sr, wgs = osr.SpatialReference(), osr.SpatialReference(); sr.ImportFromWkt(prj); wgs.ImportFromEPSG(4326)
for q in (sr, wgs): q.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
def mask(g):
    v = ogr.GetDriverByName('Memory').CreateDataSource(''); L = v.CreateLayer('r', wgs, ogr.wkbUnknown); f = ogr.Feature(L.GetLayerDefn()); f.SetGeometry(g); L.CreateFeature(f)
    m = gdal.GetDriverByName('MEM').Create('', w, h, 1, gdal.GDT_Byte); m.SetGeoTransform(geo); m.SetProjection(prj); gdal.Rasterize(m, gdal.VectorTranslate('', v, format='Memory', dstSRS=prj), burnValues=[1]); return m.ReadAsArray().astype(bool)

def png(rgba, name):
    m = gdal.GetDriverByName('MEM').Create('', w, h, 4, gdal.GDT_Byte); m.SetGeoTransform(geo); m.SetProjection(prj)
    for i in range(4): m.GetRasterBand(i + 1).WriteArray(rgba[..., i])
    g = gdal.Warp('', m, format='MEM', dstSRS='EPSG:3857', resampleAlg='near'); gt = g.GetGeoTransform(); gdal.Translate(f'{OUT}/{name}.png', g, format='PNG')
    if os.path.exists(f'{OUT}/{name}.png.aux.xml'): os.remove(f'{OUT}/{name}.png.aux.xml')
    s = osr.SpatialReference(); s.ImportFromEPSG(3857); s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); tr = osr.CoordinateTransformation(s, wgs)
    a = tr.TransformPoint(gt[0], gt[3]); b = tr.TransformPoint(gt[0] + gt[1] * g.RasterXSize, gt[3] + gt[5] * g.RasterYSize); return [[b[1], a[0]], [a[1], b[0]]]

masks = {k: mask(v[0]) for k, v in found.items()}; scenes = []
for d in DATES:
    b3, b4, b8, b11 = (read(f'{RAW}/s2/{d}-{b}.tif')[0].astype(np.float32) for b in ('B03', 'B04', 'B08', 'B11')); scl = read(f'{RAW}/s2/{d}-SCL.tif')[0]
    ok = (b3 > 0) & (b11 > 0) & ~np.isin(scl, [0, 1, 3, 8, 9, 10])        # no data, saturated, cloud shadow, cloud, cirrus
    mndwi = np.where(ok, (b3 - b11) / np.maximum(b3 + b11, 1), np.nan); ndvi = np.where(ok, (b8 - b4) / np.maximum(b8 + b4, 1), np.nan)
    water = ok & (mndwi > 0); veg = ok & ~water & ~(scl == 6)
    res = {k: {'outlineHa': round(float(m.sum()) * 0.04, 0), 'waterHa': round(float((water & m).sum()) * 0.04, 0), 'clearViewShare': round(float((ok & m).sum() / m.sum()), 3),
               'waterHaIfThresholdMinus0.1': round(float((ok & m & (mndwi > -0.1)).sum()) * 0.04, 0), 'waterHaIfThresholdPlus0.1': round(float((m & ok & (mndwi > 0.1)).sum()) * 0.04, 0)} for k, m in masks.items()}
    lo = np.stack([b4, b3, b8 * 0 + b3], -1); rgb = np.clip(np.dstack([b4, b3, b8]) / 3500 * 255, 0, 255).astype(np.uint8)   # false colour: red, green, near-infrared
    img = png(np.dstack([rgb[..., 2], rgb[..., 0], rgb[..., 1], np.where(b3 > 0, 255, 0).astype(np.uint8)]), f's2-{d}-falsecolour')
    o = np.zeros((h, w, 4), np.uint8); o[water] = (40, 120, 220, 220); png(o, f's2-{d}-water')
    q = np.zeros((h, w, 4), np.uint8); v = np.nan_to_num(ndvi, nan=-1); q[veg] = np.dstack([np.clip(200 - 200 * v, 0, 255), np.clip(110 + 110 * v, 0, 255), np.full_like(v, 60), np.full_like(v, 200)]).astype(np.uint8)[veg]; png(q, f's2-{d}-ndvi')
    scenes.append({'date': f'{d[:4]}-{d[4:6]}-{d[6:]}', 'falseColour': f's2-{d}-falsecolour.png', 'water': f's2-{d}-water.png', 'ndvi': f's2-{d}-ndvi.png', 'bounds': img, 'clearShareOfScene': round(float(ok.mean()), 3), 'meanNdviClearLand': round(float(np.nanmean(ndvi[veg])), 3), 'reservoirs': res})
    print(json.dumps(scenes[-1]))
json.dump({'product': 'Reservoir water area and vegetation index, west of Chennai, 2018-2019', 'resolutionM': 20, 'index': 'MNDWI > 0 (Xu 2006); NDVI on clear, non-water pixels', 'outlines': {k: {'osmId': v[1], 'osmName': v[2]} for k, v in found.items()}, 'scenes': scenes}, open(f'{OUT}/s2-reservoirs-2019.json', 'w', encoding='utf8'), indent=1, ensure_ascii=False)
