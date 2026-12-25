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
