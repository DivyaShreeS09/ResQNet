import { Router } from 'express';
import { z } from 'zod';
import { wrap } from '../errors.js';
import {
  calledOnMap,
  NEARBY,
  nearTown,
  oneEach,
  type PlaceHit,
  NOT_A_HOSPITAL,
  NOT_EMERGENCY,
  oneTown,
  quartersFirst,
  withoutOddPins,
  type NearbyKind,
} from '../../shared/places.js';
import type { Deps } from './shared.js';

const lat = z.coerce.number().min(6).max(37.5),
  lng = z.coerce.number().min(68).max(97.5);
const SOURCE = {
  name: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors (ODbL)',
  note: 'Added by volunteers. Not checked by any authority. A place may have moved or closed.',
};
const COL = `p.id, p.kind, p.detail, p.name, p.name_ta AS "nameTa", p.address, p.phone, p.hours, p.care, ST_Y(p.location) AS lat, ST_X(p.location) AS lng`;
/** Search, nearby places and addresses, answered from this server's own copy of the map. Searches and positions are not logged and not sent to anyone. */
export function placeRoutes(d: Deps): Router {
  const r = Router();
  const q = (sql: string, v: unknown[]) => d.db.withContext({ kind: 'service' }, c => c.query(sql, v));
  const area = `(SELECT l.name FROM osm_places l WHERE l.kind = 'locality' AND l.weight >= 60 AND ST_DWithin(l.location, x.location, 0.06) ORDER BY l.location <-> x.location LIMIT 1)`;
  /** No list of PIN code areas may be used here. The middle of the mapped addresses that carry the code stands for it. */
  const byPin = async (pin: string) => {
    const [middle, some] = await Promise.all([
      q(
        `SELECT 'pin-' || $1 AS id, 'PIN_code' AS kind, NULL AS detail, $1 AS name, NULL AS "nameTa", NULL AS address, NULL AS phone, NULL AS hours, NULL AS care, x.lat, x.lng, NULL AS metres, n AS addresses,
          (SELECT l.name FROM osm_places l WHERE l.kind = 'locality' AND l.weight >= 75 AND ST_DWithin(l.location, ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326), 0.1) ORDER BY l.location <-> ST_SetSRID(ST_MakePoint(x.lng, x.lat), 4326) LIMIT 1) AS area
         FROM (SELECT count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY ST_Y(location)) AS lat, percentile_cont(0.5) WITHIN GROUP (ORDER BY ST_X(location)) AS lng FROM osm_places WHERE address LIKE '%' || $1 || '%' OR address LIKE '%' || $2 || '%') x WHERE n > 0`,
        [pin, `${pin.slice(0, 3)} ${pin.slice(3)}`],
      ),
      q(
        `SELECT ${COL}, NULL AS metres FROM osm_places p WHERE p.address LIKE '%' || $1 || '%' ORDER BY p.weight DESC, p.name LIMIT 8`,
        [pin],
      ),
    ]);
    return [...middle.rows, ...some.rows] as Record<string, any>[] as any[];
  };
  r.get(
    '/search',
    wrap(async (req, res) => {
      const b = z
          .object({
            q: z.string().trim().min(2).max(100),
            lat: lat.default(13.0827),
            lng: lng.default(80.2707),
            kind: z.string().max(20).optional(),
          })
          .parse(req.query),
        text = calledOnMap(
          b.q
            .toLowerCase()
            .replace(/[%_\\]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim(),
        ),
        words = text
          .split(' ')
          .filter(w => w.length > 1)
          .slice(0, 6);
      if (!words.length)
        return void res.json({ success: true, availability: 'no_data', source: SOURCE, data: [] });
      // Every word has to occur; if nothing fits, the closest spelling is offered instead. Near places come before far ones.
      // A town outweighs a shop of its name, however far away it is.
      const score = (x: string) =>
        `coalesce(${x}.same, false)::int * 0.5 + coalesce(${x}.begins, false)::int * 0.35 + ${x}.s + ${x}.weight / 100.0 - least(${x}.far, 3) / CASE WHEN ${x}.weight >= 90 THEN 40 ELSE 4 END`;
      const run = async (loose: boolean, kind = b.kind) =>
        (
          await q(
            `WITH x AS (SELECT p.*, CASE WHEN $1 IN (lower(p.name), p.name_ta) THEN 1 ELSE similarity(p.search, $1) END AS s, ($1 IN (lower(p.name), p.name_ta)) AS same, (lower(p.name) LIKE $1 || '%' OR p.name_ta LIKE $1 || '%') AS begins, ST_Distance(p.location, ST_SetSRID(ST_MakePoint($3, $2), 4326)) AS far FROM osm_places p WHERE ${loose ? 'p.search % $1' : words.map((_, i) => `p.search LIKE '%' || $${i + 5} || '%'`).join(' AND ')} AND ($4::text IS NULL OR p.kind = $4) AND NOT (p.kind='hospital' AND coalesce(p.name,'') ~* '${NOT_A_HOSPITAL}')), y AS (SELECT * FROM x ORDER BY ${score('x')} DESC, x.id LIMIT 12)
      SELECT ${COL.replaceAll('p.', 'x.')}, round(ST_Distance(x.location::geography, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography))::int AS metres, CASE WHEN x.kind = 'locality' THEN NULL ELSE ${area} END AS area, coalesce(x.same, false) AS same, x.s FROM y x ORDER BY ${score('x')} DESC, x.id`,
            [text, b.lat, b.lng, kind ?? null, ...(loose ? [] : words)],
          )
        ).rows;
      const pin = /^\d{3} ?\d{3}$/.test(text) && text.replace(' ', '');
      let rows = pin ? await byPin(pin) : await run(false),
        close = false;
      if (!pin && text.length >= 4) {
        if (!rows.length) {
          rows = await run(true);
          close = rows.length > 0;
        } else if (!b.kind && !rows.some(r => r.same || r.kind === 'locality')) {
          // only a shop or street contains these letters: the town may be spelt another way
          const towns = (await run(true, 'locality')).filter(r => r.s >= 0.5).slice(0, 3);
          close = towns.length > 0;
          rows = [...towns, ...rows].slice(0, 12);
        }
      }
      rows = quartersFirst(oneEach(oneTown(rows)).map(x => ({ ...x, town: nearTown(x.lat, x.lng) }))).map(
        ({ same: _a, s: _b, ...x }) => x,
      );
      res.set('Cache-Control', 'no-store').json({
        success: true,
        availability: rows.length ? 'available' : 'no_data',
        closestSpelling: close,
        source: SOURCE,
        data: rows,
      });
    }),
  );
  r.get(
    '/nearby',
    wrap(async (req, res) => {
      const b = z
        .object({
          lat,
          lng,
          kind: z
            .string()
            .max(200)
            .transform(s => s.split(','))
            .pipe(
              z
                .array(z.enum(Object.keys(NEARBY) as [NearbyKind, ...NearbyKind[]]))
                .min(1)
                .max(8),
            ),
          km: z.coerce.number().min(0.2).max(50).default(5),
          limit: z.coerce.number().int().min(1).max(200).default(20),
        })
        .parse(req.query);
      const all = (
        await q(
          `SELECT ${COL}, round(ST_Distance(p.location::geography, h.g::geography))::int AS metres FROM osm_places p, (SELECT ST_SetSRID(ST_MakePoint($2, $1), 4326) AS g) h WHERE p.kind <> 'street' AND p.kind = ANY($3) AND NOT (p.kind='hospital' AND coalesce(p.name,'') ~* '${NOT_A_HOSPITAL}') AND ST_DWithin(p.location, h.g, $4 / 108.0) AND ST_DWithin(p.location::geography, h.g::geography, $4 * 1000) ORDER BY (p.kind = 'hospital' AND (coalesce(p.care, '') = 'special' OR p.name ~* '${NOT_EMERGENCY}')), p.location <-> h.g LIMIT $5`,
          [b.lat, b.lng, b.kind, b.km, b.limit],
        )
      ).rows;
      const rows = withoutOddPins(oneEach(all as PlaceHit[]));
      res.set('Cache-Control', 'no-store').json({
        success: true,
        availability: rows.length ? 'available' : 'no_data',
        source: SOURCE,
        data: rows,
      });
    }),
  );
  r.get(
    '/reverse',
    wrap(async (req, res) => {
      const b = z.object({ lat, lng }).parse(req.query),
        P = 'ST_SetSRID(ST_MakePoint($2, $1), 4326)',
        v = [b.lat, b.lng];
      const [street, address, local] = await Promise.all([
        q(
          `SELECT name, name_ta AS "nameTa", detail, round(ST_Distance(line::geography, ${P}::geography))::int AS metres FROM osm_places WHERE kind = 'street' AND ST_DWithin(line, ${P}, 0.003) ORDER BY line <-> ${P} LIMIT 1`,
          v,
        ),
        q(
          `SELECT name, address, round(ST_Distance(location::geography, ${P}::geography))::int AS metres FROM osm_places WHERE kind <> 'street' AND address IS NOT NULL AND ST_DWithin(location, ${P}, 0.0006) ORDER BY location <-> ${P} LIMIT 1`,
          v,
        ),
        q(
          `SELECT name, name_ta AS "nameTa", detail, round(ST_Distance(location::geography, ${P}::geography))::int AS metres FROM (SELECT * FROM osm_places WHERE kind <> 'street' AND kind = 'locality' AND ST_DWithin(location, ${P}, 0.25) ORDER BY location <-> ${P} LIMIT 60) l ORDER BY location <-> ${P}`,
          v,
        ),
      ]);
      const near = local.rows.find((l: any) => !['city', 'town', 'municipality'].includes(l.detail)) ?? null,
        town = local.rows.find((l: any) => ['city', 'town', 'municipality'].includes(l.detail)) ?? null;
      res.set('Cache-Control', 'no-store').json({
        success: true,
        availability: street.rows.length || near || town ? 'available' : 'no_data',
        source: SOURCE,
        data: {
          street: street.rows[0] ?? null,
          address: address.rows[0] ?? null,
          locality: near && near.metres < 5000 ? near : null,
          town,
        },
      });
    }),
  );
  r.get(
    '/coverage',
    wrap(async (_q, res) => {
      const rows = (
        await q(
          'SELECT kind, count(*)::int AS places, count(name_ta)::int AS "withTamil" FROM osm_places GROUP BY 1 ORDER BY 2 DESC',
          [],
        )
      ).rows;
      res.set('Cache-Control', 'public, max-age=3600').json({
        success: true,
        availability: rows.length ? 'available' : 'no_data',
        source: SOURCE,
        data: rows,
      });
    }),
  );
  return r;
}
