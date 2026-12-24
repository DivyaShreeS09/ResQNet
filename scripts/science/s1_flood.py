"""Historical flood mapping of the Chennai area from real Sentinel-1 radar scenes (Oct-Dec 2015).

Run in the official GDAL image (see docs/TECHNICAL.md):  s1_flood.py <raw-dir> <out-dir>
Output: water masks, new-water overlays (PNG in Web Mercator), polygons (GeoJSON) and a manifest with every number.

What it is: change in radar-dark (smooth, open-water-like) surface relative to 19 Oct 2015.
What it is NOT: a flood depth, a current observation, or a map of flooding in built-up streets. C-band radar at this
resolution misses most water between buildings, so absence of colour never means "was not flooded".
"""
import hashlib, json, os, sys
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions()

RAW, OUT = sys.argv[1], sys.argv[2]
REF, DATES = '2015-10-19', ['2015-11-12', '2015-11-24', '2015-12-06', '2015-12-18']
HA = 0.04                  # hectares per 20 m pixel
MIN_PIXELS = 12            # 0.48 ha minimum mapping unit
MAX_SLOPE_DEG = 5.0        # radar shadow on slopes looks like water
MAX_FALSE = 0.005
PERMANENT_OCC = 90         # JRC occurrence (%), used only to calibrate and to test
os.makedirs(OUT, exist_ok=True)

def read(p, how='near'):
    """Everything is worked at 20 m (radar and terrain averaged from 10 m): less speckle and a quarter of the memory."""
    ds = gdal.Warp('', p, format='MEM', xRes=20, yRes=20, resampleAlg=how); return ds.GetRasterBand(1).ReadAsArray(), ds.GetGeoTransform(), ds.GetProjection()

def box(a, k=3):
    """k x k mean by summed-area table (speckle reduction in linear power). Edges use the partial window."""
    r = k // 2; h, w = a.shape
    s = np.zeros((h + 1, w + 1)); s[1:, 1:] = np.cumsum(np.cumsum(a, 0, dtype=np.float64), 1)
    y0, y1 = np.clip(np.arange(h) - r, 0, h), np.clip(np.arange(h) + r + 1, 0, h)
    x0, x1 = np.clip(np.arange(w) - r, 0, w), np.clip(np.arange(w) + r + 1, 0, w)
    t = s[np.ix_(y1, x1)] - s[np.ix_(y0, x1)] - s[np.ix_(y1, x0)] + s[np.ix_(y0, x0)]
    return t / np.outer(y1 - y0, x1 - x0)

def db(p):
    a, _, _ = read(p, 'average'); valid = a > 0
    return np.where(valid, 10 * np.log10(np.maximum(box(np.where(valid, a, 0)), 1e-6)), np.nan).astype(np.float32)

def sieve(mask, geo, prj):
    m = gdal.GetDriverByName('MEM').Create('', mask.shape[1], mask.shape[0], 1, gdal.GDT_Byte)
    m.SetGeoTransform(geo); m.SetProjection(prj); m.GetRasterBand(1).WriteArray(mask.astype(np.uint8))
    gdal.SieveFilter(m.GetRasterBand(1), None, m.GetRasterBand(1), MIN_PIXELS, 8)
    return m.ReadAsArray().astype(bool) & mask, m

def rasterize(shp, geo, prj, shape):
    m = gdal.GetDriverByName('MEM').Create('', shape[1], shape[0], 1, gdal.GDT_Byte); m.SetGeoTransform(geo); m.SetProjection(prj)
    gdal.Rasterize(m, gdal.VectorTranslate('', shp, format='Memory', dstSRS='EPSG:32644', skipFailures=True, spatFilter=[79.9, 12.7, 80.45, 13.4], spatSRS='EPSG:4326'), burnValues=[1]); return m.ReadAsArray().astype(bool)

def score(pred, ref, where):
    p, r = pred & where, ref & where; tp = int((p & r).sum()); fp = int((p & ~r).sum()); fn = int((~p & r & where).sum())
    d = lambda a, b: round(a / b, 3) if b else None
    return {'precision': d(tp, tp + fp), 'recall': d(tp, tp + fn), 'iou': d(tp, tp + fp + fn), 'predictedHa': round((tp + fp) * HA, 1), 'referenceHa': round((tp + fn) * HA, 1)}

dem, geo, prj = read(f'{RAW}/dem/dem_utm.tif', 'average'); occ, _, _ = read(f'{RAW}/jrc/occ_utm.tif'); wc, _, _ = read(f'{RAW}/wc/wc.tif')
gy, gx = np.gradient(box(dem.astype(float), 3), 20.0); slope = np.degrees(np.arctan(np.hypot(gx, gy)))
wat = (wc == 80) | (wc == 0); sea = np.fliplr(np.cumprod(np.fliplr(wat), axis=1).astype(bool))       # unbroken water run from the east edge = sea
occ = np.where(occ > 100, 0, occ); h, w = dem.shape

vv, vh = {}, {}
for d in [REF] + DATES: vv[d], vh[d] = db(f'{RAW}/s1/{d}-vv.tif'), db(f'{RAW}/s1/{d}-vh.tif')
land = ~sea & (slope < MAX_SLOPE_DEG) & np.all([np.isfinite(vv[d]) & np.isfinite(vh[d]) for d in vv], axis=0)

# Calibrate the threshold on half of the 5 km blocks of the reference scene; test on the other half (no shared blocks).
yy, xx = np.mgrid[0:h, 0:w]; train_block = ((yy // 250 + xx // 250) % 2) == 0
perm, dry = land & (occ >= PERMANENT_OCC), land & (occ == 0) & (wc != 80) & (wc != 90) & (wc != 95)
P, D = perm & train_block, dry & train_block
pv, ph, qv, qh = vv[REF][P], vh[REF][P], vv[REF][D][::20], vh[REF][D][::20]     # every 20th dry pixel is ample for a rate
best = None
for tv in np.arange(-22, -11, 0.5):
    for th in np.arange(-29, -17, 0.5):
        # Dry land outnumbers water about 200 to 1, so an equal weighting of both errors would flood the map with false water.
        # Operating point fixed in advance: at most 0.5 % of dry calibration pixels called water, then the best water recall.
        if ((qv < tv) & (qh < th)).mean() > MAX_FALSE: continue
        j = ((pv < tv) & (ph < th)).mean()
        if best is None or j > best[0]: best = (float(j), float(tv), float(th))
_, TV, TH = best
water = {d: (vv[d] < TV) & (vh[d] < TH) & land for d in vv}
calib = {'vvBelowDb': TV, 'vhBelowDb': TH, 'heldOutPermanentWaterRecall': round(float(water[REF][perm & ~train_block].mean()), 3),
         'heldOutDryLandFalseWater': round(float(water[REF][dry & ~train_block].mean()), 4), 'permanentPixelsTest': int((perm & ~train_block).sum()), 'dryPixelsTest': int((dry & ~train_block).sum())}
print('calibration', calib)

WC = {10: 'tree cover', 20: 'shrubland', 30: 'grassland', 40: 'cropland', 50: 'built-up', 60: 'bare', 80: 'water', 90: 'herbaceous wetland', 95: 'mangroves'}
def overlay(rgba, name):
    m = gdal.GetDriverByName('MEM').Create('', w, h, 4, gdal.GDT_Byte); m.SetGeoTransform(geo); m.SetProjection(prj)
    for i in range(4): m.GetRasterBand(i + 1).WriteArray(rgba[..., i])
    g = gdal.Warp('', m, format='MEM', dstSRS='EPSG:3857', xRes=25, yRes=25, resampleAlg='near'); gt = g.GetGeoTransform()
    gdal.Translate(f'{OUT}/{name}.png', g, format='PNG')
    s, t = osr.SpatialReference(), osr.SpatialReference(); s.ImportFromEPSG(3857); t.ImportFromEPSG(4326)
    for q in (s, t): q.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tr = osr.CoordinateTransformation(s, t); a = tr.TransformPoint(gt[0], gt[3]); b = tr.TransformPoint(gt[0] + gt[1] * g.RasterXSize, gt[3] + gt[5] * g.RasterYSize)
    try: os.remove(f'{OUT}/{name}.png.aux.xml')
    except FileNotFoundError: pass
    return [[b[1], a[0]], [a[1], b[0]]]

scenes = []
for d in [REF] + DATES:
    grey = np.clip((vv[d] + 25) / 25 * 255, 0, 255); grey = np.nan_to_num(grey).astype(np.uint8)
    bounds = overlay(np.dstack([grey, grey, grey, np.where(np.isfinite(vv[d]), 255, 0).astype(np.uint8)]), f's1-{d}-vv')
    e = {'date': d, 'radarImage': f's1-{d}-vv.png', 'bounds': bounds, 'openWaterHa': round(float(water[d].sum()) * HA, 1)}
    if d != REF:
        new, _ = sieve(water[d] & ~water[REF], geo, prj)
        rgba = np.zeros((h, w, 4), np.uint8); rgba[water[REF]] = (40, 90, 160, 170); rgba[new] = (230, 80, 40, 210)
        e.update({'overlay': f's1-{d}-newwater.png', 'overlayBounds': overlay(rgba, f's1-{d}-newwater'), 'newWaterHa': round(float(new.sum()) * HA, 1),
                  'newWaterByLandCoverHa': {n: round(float((new & (wc == c)).sum()) * HA, 1) for c, n in WC.items() if (new & (wc == c)).any()}})
        m = gdal.GetDriverByName('MEM').Create('', w, h, 1, gdal.GDT_Byte); m.SetGeoTransform(geo); m.SetProjection(prj); m.GetRasterBand(1).WriteArray(new.astype(np.uint8))
        v = ogr.GetDriverByName('Memory').CreateDataSource(''); sr = osr.SpatialReference(); sr.ImportFromWkt(prj); L = v.CreateLayer('w', sr, ogr.wkbPolygon); L.CreateField(ogr.FieldDefn('v', ogr.OFTInteger))
        gdal.Polygonize(m.GetRasterBand(1), m.GetRasterBand(1), L, 0, ['8CONNECTED=8'])
        gdal.VectorTranslate(f'{OUT}/s1-{d}-newwater.geojson', v, format='GeoJSON', dstSRS='EPSG:4326', layerCreationOptions=['COORDINATE_PRECISION=5']); e['polygons'] = L.GetFeatureCount(); e['polygonFile'] = f's1-{d}-newwater.geojson'
        e['_new'] = new
    scenes.append(e); print({k: v for k, v in e.items() if k != '_new'})

# Comparison with UNOSAT's analyst-reviewed product for the two dates it covers. Same satellite scenes, different analysts and
# method, and a different pre-flood image, so this is agreement between products, not accuracy against ground truth.
val = []
for d, shp in (('2015-11-12', 'S1_20151112_Flood'), ('2015-11-24', 'S1_20151124_Flood')):
    u = rasterize(f'{RAW}/unosat/x/{shp}.shp', geo, prj, (h, w)); pre = rasterize(f'{RAW}/unosat/x/S1_20150901_PreFlood.shp', geo, prj, (h, w)) | rasterize(f'{RAW}/unosat/x/LS8_20151014_PreFlood.shp', geo, prj, (h, w))
    new = next(s for s in scenes if s['date'] == d)['_new']
    val.append({'date': d, 'newWaterVsUnosatNewWater': score(new, u & ~pre, land), 'allWaterVsUnosatAllWater': score(water[d], u | pre, land),
                'allWaterOutsideBuiltUpVsUnosat': score(water[d], u | pre, land & (wc != 50))}); print(val[-1])
for s in scenes: s.pop('_new', None)

inputs = {}
for d in [REF] + DATES:
    for p in ('vv', 'vh'):
        f = f'{RAW}/s1/{d}-{p}.tif'; inputs[os.path.basename(f)] = hashlib.sha256(open(f, 'rb').read()).hexdigest()
json.dump({'product': 'Historical radar water mapping, Chennai area, Oct-Dec 2015', 'referenceDate': REF, 'resolutionM': 20, 'minMappingUnitHa': round(MIN_PIXELS * HA, 2), 'areaAnalysedHa': round(float(land.sum()) * HA),
           'builtUpShareOfArea': round(float((land & (wc == 50)).sum() / land.sum()), 3), 'calibration': calib, 'scenes': scenes, 'comparisonWithUnosat': val, 'inputSha256': inputs}, open(f'{OUT}/s1-flood-2015.json', 'w'), indent=1)
