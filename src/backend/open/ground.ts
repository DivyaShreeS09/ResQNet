import { fromUrl } from 'geotiff';

const kept = new Map<string, number>();
const two = (n: number, w: number) => String(Math.floor(n)).padStart(w, '0');
/** Height of the ground in metres, from the Copernicus 90 m elevation model. Only the few bytes around the point are read. */
export async function groundHeight(lat: number, lng: number): Promise<number | null> {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`,
    known = kept.get(key);
  if (known !== undefined) return known;
  const id = `Copernicus_DSM_COG_30_N${two(lat, 2)}_00_E${two(lng, 3)}_00_DEM`;
  try {
    const tif = await fromUrl(
        `https://copernicus-dem-90m.s3.amazonaws.com/${id}/${id}.tif`,
        {},
        AbortSignal.timeout(8000),
      ),
      img = await tif.getImage(),
      [w, h] = [img.getWidth(), img.getHeight()],
      x = Math.min(w - 1, Math.floor((lng - Math.floor(lng)) * w)),
      y = Math.min(h - 1, Math.floor((1 - (lat - Math.floor(lat))) * h)),
      [v] = (await img.readRasters({ window: [x, y, x + 1, y + 1] })) as unknown as ArrayLike<number>[],
      m = Math.round(v[0]);
    if (!Number.isFinite(m)) return null;
    if (kept.size > 5000) kept.clear();
    kept.set(key, m);
    return m;
  } catch {
    return null; // unknown height: the caller leaves the temperature out
  }
}
