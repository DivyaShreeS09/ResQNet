import { XMLParser } from 'fast-xml-parser';

export class XmlError extends Error {}

/**
 * Parses untrusted XML without resolving anything: DTDs and entity declarations are rejected outright (XXE / billion-laughs),
 * external resources are never fetched (the parser has no such capability), and size/depth are bounded.
 */
export function parseXml(
  input: Buffer | string,
  opts: { maxBytes?: number; maxDepth?: number } = {},
): Record<string, any> {
  const text = typeof input === 'string' ? input : input.toString('utf8');
  if (text.length > (opts.maxBytes ?? 2_000_000)) throw new XmlError('xml_too_large');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[.{200000,}/is.test(text))
    throw new XmlError('xml_dtd_or_entity_forbidden');
  if (/<\?xml-stylesheet/i.test(text)) throw new XmlError('xml_stylesheet_forbidden');
  const depth = maxDepth(text);
  if (depth > (opts.maxDepth ?? 40)) throw new XmlError('xml_too_deep');
  const p = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    processEntities: false,
    trimValues: true,
    parseTagValue: false,
    parseAttributeValue: false,
    allowBooleanAttributes: false,
  });
  try {
    return p.parse(text, true) as Record<string, any>;
  } catch (e) {
    throw new XmlError(`xml_malformed: ${(e as Error).message.slice(0, 120)}`);
  }
}
function maxDepth(s: string): number {
  let d = 0,
    m = 0;
  for (const t of s.matchAll(/<(\/?)([A-Za-z_][^\s>\/]*)[^>]*?(\/?)>/g)) {
    if (t[1]) d--;
    else if (!t[3]) {
      d++;
      if (d > m) m = d;
    }
  }
  return m;
}

export interface CapAlert {
  identifier: string;
  sender: string;
  sentAt: string;
  status: 'actual' | 'exercise' | 'system' | 'test' | 'draft';
  msgType: 'alert' | 'update' | 'cancel' | 'ack' | 'error';
  scope: string | null;
  references: { sender: string; identifier: string; sent: string }[];
  infos: CapInfo[];
}
export interface CapInfo {
  language: string | null;
  category: string | null;
  event: string | null;
  urgency: string | null;
  severity: string | null;
  certainty: string | null;
  effective: string | null;
  onset: string | null;
  expires: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  polygonUrl: string | null;
  areas: { desc: string; geocodes: { system: string; value: string }[]; polygons: [number, number][][] }[];
}
export class CapError extends Error {}

const unesc = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const arr = <T>(v: T | T[] | undefined | null): T[] =>
  v == null || v === '' ? [] : Array.isArray(v) ? v : [v];
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? unesc(v.trim()) : null);
const STATUS = ['actual', 'exercise', 'system', 'test', 'draft'] as const,
  MSG = ['alert', 'update', 'cancel', 'ack', 'error'] as const;

/** CAP requires timestamps with an explicit offset. Anything else is rejected, never guessed. */
export function capTime(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s))
    throw new CapError(`invalid_cap_time:${s.slice(0, 40)}`);
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new CapError(`invalid_cap_time:${s.slice(0, 40)}`);
  return new Date(t).toISOString();
}

/** CAP polygons are "lat,lon lat,lon …" with the first point repeated last. Returned as GeoJSON-order [lon,lat] rings. */
export function capPolygon(text: string): [number, number][] {
  const pts = text
    .trim()
    .split(/\s+/)
    .map(p => {
      const [la, lo] = p.split(',').map(Number);
      return [lo, la] as [number, number];
    });
  if (
    pts.length < 4 ||
    pts.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 90 || Math.abs(x) > 180)
  )
    throw new CapError('invalid_cap_polygon');
  const [f, l] = [pts[0], pts[pts.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) throw new CapError('cap_polygon_not_closed');
  return pts;
}

export function parseCap(xml: Buffer | string): CapAlert {
  const doc = parseXml(xml);
  const a = doc.alert;
  if (!a || typeof a !== 'object') throw new CapError('not_a_cap_alert');
  const identifier = str(a.identifier),
    sender = str(a.sender);
  if (!identifier || !sender) throw new CapError('missing_identifier_or_sender');
  const sentAt = capTime(a.sent);
  if (!sentAt) throw new CapError('missing_sent');
  const status = str(a.status)?.toLowerCase() as CapAlert['status'],
    msgType = str(a.msgType)?.toLowerCase() as CapAlert['msgType'];
  if (!STATUS.includes(status)) throw new CapError(`invalid_status:${status}`);
  if (!MSG.includes(msgType)) throw new CapError(`invalid_msgType:${msgType}`);
  // <references> is a space-separated list of "sender,identifier,sent" (sender/identifier may not contain spaces or commas).
  const references = (str(a.references) ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map(r => {
      const [s, i, ...t] = r.split(',');
      return { sender: s, identifier: i, sent: t.join(',') };
    })
    .filter(r => r.sender && r.identifier);
  const infos: CapInfo[] = arr<any>(a.info).map(i => {
    const params = arr<any>(i.parameter);
    const polyUrl = params.find(p => str(p.valueName) === 'Polygon URL');
    return {
      language: str(i.language),
      category: str(i.category),
      event: str(i.event),
      urgency: str(i.urgency),
      severity: str(i.severity),
      certainty: str(i.certainty),
      effective: capTime(i.effective),
      onset: capTime(i.onset),
      expires: capTime(i.expires),
      headline: str(i.headline),
      description: str(i.description),
      instruction: str(i.instruction),
      polygonUrl: polyUrl ? str(polyUrl.value) : null,
      areas: arr<any>(i.area).map(ar => ({
        desc: str(ar.areaDesc) ?? '',
        geocodes: arr<any>(ar.geocode)
          .map(g => ({ system: str(g.valueName) ?? '', value: str(g.value) ?? '' }))
          .filter(g => g.system && g.value),
        polygons: arr<any>(ar.polygon).map(p => capPolygon(String(p))),
      })),
    };
  });
  return { identifier, sender, sentAt, status, msgType, scope: str(a.scope), references, infos };
}

/** Index pages list CAP documents by link. Only same-origin FetchXMLFile?identifier=<digits> links are extracted: no general scraping. */
export function extractCapLinks(html: string, origin: string, max = 200): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href="([^"]+)"/g)) {
    let u: URL;
    try {
      u = new URL(unesc(m[1]), origin);
    } catch {
      continue;
    }
    if (
      u.origin === origin &&
      /\/FetchXMLFile$/.test(u.pathname) &&
      /^\d{6,24}$/.test(u.searchParams.get('identifier') ?? '') &&
      [...u.searchParams.keys()].length === 1
    )
      out.add(u.toString());
    if (out.size >= max) break;
  }
  return [...out];
}
