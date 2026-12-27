import { Router } from 'express';
import { z } from 'zod';
import { wrap } from '../errors.js';
import { NEARBY, NOT_A_HOSPITAL, NOT_EMERGENCY, type NearbyKind } from '../../shared/places.js';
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
        text = b.q
          .toLowerCase()
          .replace(/[%_\\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
        words = text
          .split(' ')
          .filter(w => w.length > 1)
          .slice(0, 6);
      if (!words.length)
        return void res.json({ success: true, availability: 'no_data', source: SOURCE, data: [] });
      // Every word has to occur; if nothing fits, the closest spelling is offered instead. Near places come before far ones.
      const run = async (loose: boolean) =>
        (
          await q(
            `WITH x AS (SELECT p.*, similarity(p.search, $1) AS s, ($1 IN (lower(p.name), p.name_ta)) AS same, (lower(p.name) LIKE $1 || '%' OR p.name_ta LIKE $1 || '%') AS begins, ST_Distance(p.location, ST_SetSRID(ST_MakePoint($3, $2), 4326)) AS far FROM osm_places p WHERE ${loose ? 'p.search % $1' : words.map((_, i) => `p.search LIKE '%' || $${i + 5} || '%'`).join(' AND ')} AND ($4::text IS NULL OR p.kind = $4) AND NOT (p.kind='hospital' AND coalesce(p.name,'') ~* '${NOT_A_HOSPITAL}') ORDER BY ($1 IN (lower(p.name), p.name_ta)) IS TRUE DESC, similarity(p.search, $1) + p.weight / 200.0 - least(ST_Distance(p.location, ST_SetSRID(ST_MakePoint($3, $2), 4326)), 3) / 4 DESC LIMIT 60)
      SELECT ${COL.replaceAll('p.', 'x.')}, round(ST_Distance(x.location::geography, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography))::int AS metres, CASE WHEN x.kind = 'locality' THEN NULL ELSE ${area} END AS area FROM x ORDER BY (coalesce(x.same, false)::int * 0.5 + coalesce(x.begins, false)::int * 0.35 + x.s + x.weight / 160.0 - least(x.far, 3) / 4) DESC LIMIT 12`,
            [text, b.lat, b.lng, b.kind ?? null, ...(loose ? [] : words)],
          )
        ).rows;
      let rows = await run(false),
        close = false;
      if (!rows.length && text.length >= 4) {
        rows = await run(true);
        close = rows.length > 0;
      }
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
      const rows = (
        await q(
          `SELECT ${COL}, round(ST_Distance(p.location::geography, h.g::geography))::int AS metres FROM osm_places p, (SELECT ST_SetSRID(ST_MakePoint($2, $1), 4326) AS g) h WHERE p.kind <> 'street' AND p.kind = ANY($3) AND NOT (p.kind='hospital' AND coalesce(p.name,'') ~* '${NOT_A_HOSPITAL}') AND ST_DWithin(p.location, h.g, $4 / 108.0) AND ST_DWithin(p.location::geography, h.g::geography, $4 * 1000) ORDER BY (p.kind = 'hospital' AND (coalesce(p.care, '') = 'special' OR p.name ~* '${NOT_EMERGENCY}')), p.location <-> h.g LIMIT $5`,
          [b.lat, b.lng, b.kind, b.km, b.limit],
        )
      ).rows;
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
