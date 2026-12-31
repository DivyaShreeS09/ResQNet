/** Reads the small regional files NOAA cuts from its GFS forecast (GRIB edition 2, regular grid, simple or complex packing). */
export interface Field {
  category: number;
  number: number;
  /** Hours after the start of the run: a period for rain and highest temperature, one moment otherwise. */
  fromH: number;
  toH: number;
  at: (lat: number, lng: number) => number;
}
const signed = (b: Buffer, o: number, n: number) => {
  const v = b.readUIntBE(o, n),
    top = 2 ** (n * 8 - 1);
  return v >= top ? top - v : v;
};
export function readGrib(b: Buffer): Field[] {
  const out: Field[] = [];
  let p = 0;
  while (p + 16 <= b.length) {
    if (b.toString('latin1', p, p + 4) !== 'GRIB' || b[p + 7] !== 2) throw new Error('unexpected_format');
    const end = p + Number(b.readBigUInt64BE(p + 8));
    if (end > b.length) throw new Error('unexpected_format');
    let s = p + 16,
      grid = { ni: 0, nj: 0, la1: 0, lo1: 0, la2: 0, step: 0 },
      head: Omit<Field, 'at'> = { category: 0, number: 0, fromH: 0, toH: 0 },
      drs = 0;
    while (s < end - 4) {
      const len = b.readUInt32BE(s),
        sec = b[s + 4];
      if (len < 5) throw new Error('unexpected_format');
      if (sec === 3) {
        if (b.readUInt16BE(s + 12) !== 0 || b[s + 71] & 0xb0) throw new Error('unsupported_grid');
        grid = {
          ni: b.readUInt32BE(s + 30),
          nj: b.readUInt32BE(s + 34),
          la1: signed(b, s + 46, 4) / 1e6,
          lo1: signed(b, s + 50, 4) / 1e6,
          la2: signed(b, s + 55, 4) / 1e6,
          step: b.readUInt32BE(s + 63) / 1e6,
        };
      } else if (sec === 4) {
        const t = b.readUInt16BE(s + 7);
        if (b[s + 17] !== 1) throw new Error('unsupported_time'); // hours
        const from = b.readUInt32BE(s + 18);
        let to = from;
        if (t === 8) {
          const unit = b[s + 48],
            n = b.readUInt32BE(s + 49);
          to = from + n * (unit === 1 ? 1 : unit === 2 ? 24 : unit === 11 ? 6 : unit === 10 ? 3 : NaN);
        }
        head = { category: b[s + 9], number: b[s + 10], fromH: from, toH: to };
      } else if (sec === 5) drs = s;
      else if (sec === 6 && b[s + 5] !== 255) throw new Error('unsupported_bitmap');
      else if (sec === 7) {
        const v = unpack(b, drs, s + 5, s + len),
          g = grid,
          dir = g.la2 < g.la1 ? -1 : 1;
        out.push({
          ...head,
          at: (lat, lng) => {
            const i = Math.round((lng - g.lo1) / g.step),
              j = Math.round(((lat - g.la1) / g.step) * dir);
            return i < 0 || j < 0 || i >= g.ni || j >= g.nj ? NaN : v[j * g.ni + i];
          },
        });
      }
      s += len;
    }
    p = end;
  }
  return out;
}
function unpack(b: Buffer, d: number, from: number, to: number): Float64Array {
  const n = b.readUInt32BE(d + 5),
    kind = b.readUInt16BE(d + 9),
    R = b.readFloatBE(d + 11),
    E = 2 ** signed(b, d + 15, 2),
    D = 10 ** signed(b, d + 17, 2),
    bits = b[d + 19],
    out = new Float64Array(n);
  let pos = from * 8;
  const take = (w: number) => {
      let v = 0;
      if (pos + w > to * 8) throw new Error('unexpected_format');
      for (; w > 0;) {
        const free = 8 - (pos & 7),
          k = Math.min(free, w);
        v = v * 2 ** k + ((b[pos >> 3] >> (free - k)) & ((1 << k) - 1));
        pos += k;
        w -= k;
      }
      return v;
    },
    align = () => (pos = Math.ceil(pos / 8) * 8);
  if (kind === 0) {
    for (let i = 0; i < n; i++) out[i] = (R + take(bits) * E) / D;
    return out;
  }
  if ((kind !== 2 && kind !== 3) || b[d + 22] !== 0) throw new Error('unsupported_packing');
  const groups = b.readUInt32BE(d + 31),
    refW = b[d + 35],
    bitsW = b[d + 36],
    refL = b.readUInt32BE(d + 37),
    inc = b[d + 41],
    last = b.readUInt32BE(d + 42),
    bitsL = b[d + 46],
    order = kind === 3 ? b[d + 47] : 0,
    extra = kind === 3 ? b[d + 48] : 0;
  const start: number[] = [];
  let min = 0;
  if (order) {
    const big = () => {
      const v = signed(b, pos / 8, extra);
      pos += extra * 8;
      return v;
    };
    if (extra) {
      for (let i = 0; i < order; i++) start.push(big());
      min = big();
    } else start.push(...Array<number>(order).fill(0));
  }
  const many = (w: number) => {
      const r = Array.from({ length: groups }, () => (w ? take(w) : 0));
      align();
      return r;
    },
    ref = many(bits),
    width = many(bitsW).map(x => x + refW),
    length = many(bitsL).map(x => x * inc + refL);
  if (groups) length[groups - 1] = last;
  const x = new Float64Array(n);
  let k = 0;
  for (let g = 0; g < groups; g++)
    for (let i = 0; i < length[g] && k < n; i++) x[k++] = ref[g] + (width[g] ? take(width[g]) : 0);
  if (k !== n) throw new Error('unexpected_format');
  if (order)
    for (let i = 0; i < n; i++)
      x[i] = i < order ? start[i] : x[i] + min + (order === 1 ? x[i - 1] : 2 * x[i - 1] - x[i - 2]);
  for (let i = 0; i < n; i++) out[i] = (R + x[i] * E) / D;
  return out;
}

export const NOMADS = 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl';
/** Rain, highest temperature and storm energy over Tamil Nadu, for one hour of the midnight run. About 4 KB. */
export const gfsUrl = (run: string, hour: number) =>
  `${NOMADS}?file=gfs.t00z.pgrb2.0p25.f${String(hour).padStart(3, '0')}&lev_surface=on&lev_2_m_above_ground=on&var_APCP=on&var_TMAX=on&var_CAPE=on&subregion=&leftlon=76&rightlon=81&toplat=14&bottomlat=7.5&dir=%2Fgfs.${run.replaceAll('-', '')}%2F00%2Fatmos`;
/** One place, day by day. Rain is summed from 08:30 to 08:30 as Indian gauges are read; the other two cover 05:30 to 20:30. */
export async function gfsDays(
  run: string,
  places: { id: string; lat: number; lng: number }[],
  get: (url: string) => Promise<Buffer>,
) {
  const of = async (h: number) => readGrib(await get(gfsUrl(run, h)));
  const rainTo = (f: Field[], h: number) =>
    f.find(x => x.category === 1 && x.number === 8 && !x.fromH && x.toH === h);
  let before = rainTo(await of(3), 3);
  const days: { station: string; day: string; lead: number; rainMm: number; maxC: number; cape: number }[] =
    [];
  for (let k = 1; k <= 7; k++) {
    const z = 24 * k,
      sum = rainTo(await of(z + 3), z + 3),
      f = [...(await of(z + 6)), ...(await of(z + 9)), ...(await of(z + 12)), ...(await of(z + 15))],
      hot = f.filter(x => x.category === 0 && x.number === 4),
      cape = f.filter(x => x.category === 7 && x.number === 6);
    if (!before || !sum || !hot.length || !cape.length) throw new Error('unexpected_format');
    const day = new Date(Date.parse(`${run}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
    for (const p of places)
      days.push({
        station: p.id,
        day,
        lead: k,
        rainMm: Math.max(0, Math.round((sum.at(p.lat, p.lng) - before.at(p.lat, p.lng)) * 10) / 10),
        maxC: Math.round((Math.max(...hot.map(x => x.at(p.lat, p.lng))) - 273.15) * 10) / 10,
        cape: Math.round(Math.max(0, ...cape.map(x => x.at(p.lat, p.lng)))),
      });
    before = sum;
  }
  return days;
}

/** The height the model itself gives the ground in each square. A hill town can lie more than 1,000 m above it. */
export const groundUrl = (run: string) =>
  `${NOMADS}?file=gfs.t00z.pgrb2.0p25.f003&lev_surface=on&var_HGT=on&subregion=&leftlon=76&rightlon=81&toplat=14&bottomlat=7.5&dir=%2Fgfs.${run.replaceAll('-', '')}%2F00%2Fatmos`;
export async function gfsGround(
  run: string,
  lat: number,
  lng: number,
  get: (url: string) => Promise<Buffer>,
) {
  const f = readGrib(await get(groundUrl(run))).find(x => x.category === 3 && x.number === 5);
  if (!f) throw new Error('unexpected_format');
  return Math.round(f.at(lat, lng));
}
