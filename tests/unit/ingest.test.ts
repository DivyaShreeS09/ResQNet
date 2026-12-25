import { describe, it, expect } from 'vitest';
import { parseXml, XmlError } from '../../src/backend/ingest/xml.js';
import { parseCap, capTime, capPolygon, extractCapLinks, CapError } from '../../src/backend/ingest/cap.js';
import { safeFetch, isForbiddenAddress, SourceFetchError } from '../../src/backend/ingest/net.js';
import {
  validateObservation,
  isConflict,
  stableHash,
  schemaFingerprint,
  isStale,
  checkTimes,
} from '../../src/backend/ingest/quality.js';
import { normalizeValue } from '../../src/backend/ingest/records.js';

// All CAP documents below are synthetic test fixtures written for this repository. They are not copies of any government alert.
const cap = (over: Record<string, string> = {}, info = '') => `<?xml version="1.0" encoding="UTF-8"?>
<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
  <cap:identifier>${over.identifier ?? 'TEST-0001'}</cap:identifier><cap:sender>test-sender.invalid</cap:sender>
  <cap:sent>${over.sent ?? '2026-12-01T10:00:00+05:30'}</cap:sent><cap:status>${over.status ?? 'Actual'}</cap:status>
  <cap:msgType>${over.msgType ?? 'Alert'}</cap:msgType><cap:scope>Public</cap:scope>
  ${over.references ? `<cap:references>${over.references}</cap:references>` : ''}
  ${
    info ||
    `<cap:info><cap:language>en-IN</cap:language><cap:category>Met</cap:category><cap:event>TEST EVENT</cap:event>
    <cap:urgency>Expected</cap:urgency><cap:severity>Moderate</cap:severity><cap:certainty>Likely</cap:certainty>
    <cap:effective>2026-12-01T10:00:00+05:30</cap:effective><cap:expires>2026-12-01T22:00:00+05:30</cap:expires>
    <cap:headline>Test &amp; headline</cap:headline><cap:description>Original text</cap:description>
    <cap:area><cap:areaDesc>Test area</cap:areaDesc><cap:geocode><cap:valueName>LGD District Code</cap:valueName><cap:value>9999</cap:value></cap:geocode>
      <cap:polygon>13.0,80.0 13.0,80.1 13.1,80.1 13.0,80.0</cap:polygon></cap:area></cap:info>`
  }
</cap:alert>`;

describe('parseXml', () => {
  it('rejects DOCTYPE and entity declarations (XXE / billion laughs)', () => {
    expect(() =>
      parseXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'),
    ).toThrow(XmlError);
    expect(() => parseXml('<!DOCTYPE a><a/>')).toThrow(/forbidden/);
  });
  it('rejects stylesheets, oversize and over-deep documents and malformed XML', () => {
    expect(() => parseXml('<?xml-stylesheet href="x"?><a/>')).toThrow(XmlError);
    expect(() => parseXml('<a>' + 'x'.repeat(100) + '</a>', { maxBytes: 50 })).toThrow(/too_large/);
    expect(() => parseXml('<a>'.repeat(60) + '</a>'.repeat(60))).toThrow(/too_deep/);
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
  });
});

describe('CAP parsing', () => {
  it('parses a namespaced CAP 1.2 alert and keeps original text', () => {
    const a = parseCap(cap());
    expect(a.identifier).toBe('TEST-0001');
    expect(a.status).toBe('actual');
    expect(a.msgType).toBe('alert');
    expect(a.sentAt).toBe('2026-12-01T04:30:00.000Z'); // +05:30 normalised to UTC
    expect(a.infos[0].headline).toBe('Test & headline');
    expect(a.infos[0].areas[0].geocodes[0]).toEqual({ system: 'LGD District Code', value: '9999' });
    expect(a.infos[0].areas[0].polygons[0][0]).toEqual([80.0, 13.0]); // [lon, lat]
  });
  it('parses references and keeps update/cancel msgTypes', () => {
    const a = parseCap(
      cap({ msgType: 'Cancel', references: 'test-sender.invalid,TEST-0000,2026-12-01T09:00:00+05:30' }),
    );
    expect(a.msgType).toBe('cancel');
    expect(a.references).toEqual([
      { sender: 'test-sender.invalid', identifier: 'TEST-0000', sent: '2026-12-01T09:00:00+05:30' },
    ]);
  });
  it('rejects timestamps without an explicit offset instead of guessing the zone', () => {
    expect(() => capTime('2026-12-01T10:00:00')).toThrow(CapError);
    expect(() => parseCap(cap({ sent: '2026-12-01T10:00:00' }))).toThrow(/invalid_cap_time/);
    expect(capTime('2026-12-01T10:00:00Z')).toBe('2026-12-01T10:00:00.000Z');
  });
  it('rejects invalid status, msgType, identifiers and non-CAP documents', () => {
    expect(() => parseCap(cap({ status: 'Bogus' }))).toThrow(/invalid_status/);
    expect(() => parseCap(cap({ msgType: 'Bogus' }))).toThrow(/invalid_msgType/);
    expect(() => parseCap('<other/>')).toThrow(/not_a_cap_alert/);
    expect(() => parseCap('<alert><sender>x</sender></alert>')).toThrow(/missing_identifier/);
  });
  it('rejects malformed XML and DOCTYPE inside CAP', () => {
    expect(() => parseCap('<alert><identifier>x</alert>')).toThrow();
    expect(() => parseCap('<!DOCTYPE alert [<!ENTITY a "b">]><alert/>')).toThrow(XmlError);
  });
  it('validates polygons: closed ring, coordinate ranges', () => {
    expect(capPolygon('0,0 0,1 1,1 0,0')).toHaveLength(4);
    expect(() => capPolygon('0,0 0,1 1,1 5,5')).toThrow(/not_closed/);
    expect(() => capPolygon('95,0 0,1 1,1 95,0')).toThrow(/invalid_cap_polygon/);
    expect(() => capPolygon('0,0 1,1')).toThrow(CapError);
  });
  it('extracts only same-origin FetchXMLFile?identifier=<digits> links', () => {
    const html = `<a href="https://x.invalid/p/FetchXMLFile?identifier=1234567">a</a><a href="https://evil.invalid/p/FetchXMLFile?identifier=1234567">b</a>
      <a href="/p/FetchXMLFile?identifier=abc">c</a><a href="/p/FetchXMLFile?identifier=7654321&amp;x=1">d</a><a href="/p/other?identifier=1234567">e</a><a href="/p/FetchXMLFile?identifier=2222222">f</a>`;
    expect(extractCapLinks(html, 'https://x.invalid')).toEqual([
      'https://x.invalid/p/FetchXMLFile?identifier=1234567',
      'https://x.invalid/p/FetchXMLFile?identifier=2222222',
    ]);
  });
});

const body = (s: string) => ({
  [Symbol.asyncIterator]: async function* () {
    yield Buffer.from(s);
  },
});
const ok =
  (s: string, ct = 'text/xml', extra: Record<string, string> = {}) =>
  async () => ({ status: 200, headers: { 'content-type': ct, ...extra }, body: body(s) });
const base = { allowedHosts: ['data.test.invalid'], allowedContentTypes: ['text/xml'] };

describe('safeFetch', () => {
  it('fetches an allowed https host and hashes the body', async () => {
    const r = await safeFetch('https://data.test.invalid/a', { ...base, transport: ok('<a/>') });
    expect(r.body.toString()).toBe('<a/>');
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it.each([
    ['http scheme', 'http://data.test.invalid/a'],
    ['other host', 'https://other.invalid/a'],
    ['IP literal', 'https://8.8.8.8/a'],
    ['credentials', 'https://u:p@data.test.invalid/a'],
    ['port', 'https://data.test.invalid:8443/a'],
    ['loopback literal', 'https://127.0.0.1/a'],
  ])('refuses %s', async (_n, url) => {
    await expect(safeFetch(url, { ...base, transport: ok('x') })).rejects.toMatchObject({
      cls: 'host_not_allowed',
    });
  });
  it('refuses hosts resolving to private addresses (DNS check)', async () => {
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, resolve: async () => ['10.0.0.5'] }),
    ).rejects.toMatchObject({ cls: 'host_not_allowed' });
    await expect(
      safeFetch('https://data.test.invalid/a', {
        ...base,
        resolve: async () => ['93.184.216.34', '169.254.169.254'],
      }),
    ).rejects.toMatchObject({ cls: 'host_not_allowed' });
  });
  it('re-validates redirects against the allow-list and bounds their count', async () => {
    const redirect = (loc: string) => async () => ({
      status: 302,
      headers: { location: loc },
      body: body(''),
    });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, transport: redirect('https://evil.invalid/x') }),
    ).rejects.toMatchObject({ cls: 'host_not_allowed' });
    await expect(
      safeFetch('https://data.test.invalid/a', {
        ...base,
        transport: redirect('http://data.test.invalid/x'),
      }),
    ).rejects.toMatchObject({ cls: 'host_not_allowed' });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, maxRedirects: 2, transport: redirect('/loop') }),
    ).rejects.toMatchObject({ cls: 'redirect_refused' });
    let n = 0;
    const r = await safeFetch('https://data.test.invalid/a', {
      ...base,
      transport: async () => (n++ ? ok('<a/>')() : redirect('/b')()),
    });
    expect(r.finalUrl).toBe('https://data.test.invalid/b');
  });
  it('enforces content type and size (declared and streamed)', async () => {
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, transport: ok('x', 'text/html') }),
    ).rejects.toMatchObject({ cls: 'bad_content_type' });
    await expect(
      safeFetch('https://data.test.invalid/a', {
        ...base,
        maxBytes: 10,
        transport: ok('x', 'text/xml', { 'content-length': '999' }),
      }),
    ).rejects.toMatchObject({ cls: 'too_large' });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, maxBytes: 3, transport: ok('0123456789') }),
    ).rejects.toMatchObject({ cls: 'too_large' });
  });
  it('classifies HTTP, rate-limit, TLS, timeout and network failures', async () => {
    const st = (s: number) => async () => ({ status: s, headers: {}, body: body('') });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, transport: st(500) }),
    ).rejects.toMatchObject({ cls: 'http_error', httpStatus: 500 });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, transport: st(429) }),
    ).rejects.toMatchObject({ cls: 'rate_limited' });
    const fail = (code: string, message: string) => async () => {
      throw Object.assign(new Error(message), { code });
    };
    await expect(
      safeFetch('https://data.test.invalid/a', {
        ...base,
        transport: fail('CERT_HAS_EXPIRED', 'certificate has expired'),
      }),
    ).rejects.toMatchObject({ cls: 'tls_failure' });
    await expect(
      safeFetch('https://data.test.invalid/a', { ...base, transport: fail('ECONNRESET', 'reset') }),
    ).rejects.toMatchObject({ cls: 'network_error' });
    await expect(
      safeFetch('https://data.test.invalid/a', {
        ...base,
        timeoutMs: 20,
        transport: (_u, _h, signal) =>
          new Promise((_r, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))),
      }),
    ).rejects.toMatchObject({ cls: 'timeout' });
  });
  it('never relaxes TLS verification in the real transport', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/backend/ingest/net.ts', 'utf8');
    expect(src).toContain('rejectUnauthorized: true');
    expect(src).not.toMatch(/rejectUnauthorized:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/);
  });
  it('flags private, loopback, link-local, CGNAT, multicast and mapped addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.1.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      'fe80::1',
      'fd00::1',
      '::ffff:10.0.0.1',
    ])
      expect(isForbiddenAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111'])
      expect(isForbiddenAddress(ip), ip).toBe(false);
  });
  it('SourceFetchError carries a class', () =>
    expect(new SourceFetchError('timeout', 'x').cls).toBe('timeout'));
});

const NOW = new Date('2026-12-10T12:00:00Z');
const obs = (o: Record<string, unknown> = {}) => ({
  type: 'rainfall_observation',
  stationRef: 'TEST-1',
  value: 12,
  unit: 'mm',
  basis: 'station',
  observedAt: '2026-12-10T11:00:00Z',
  ...o,
});

describe('observation quality rules', () => {
  it('accepts a valid observation and normalises units', () => {
    expect(validateObservation(obs(), { now: NOW }).ok).toBe(true);
    expect(validateObservation(obs({ value: 2, unit: 'cm' }), { now: NOW }).normalized).toMatchObject({
      value: 20,
      unit: 'mm',
      originalValue: 2,
      originalUnit: 'cm',
    });
    expect(normalizeValue('reservoir_storage', 1, 'TMC')).toMatchObject({ unit: 'mcm' });
    expect(
      validateObservation(obs({ type: 'temperature_observation', value: 86, unit: 'F' }), {
        now: NOW,
        bounds: null,
      }).normalized?.value,
    ).toBeCloseTo(30);
  });
  it('rejects missing/unknown units, negative rainfall, impossible temperatures, and wrong basis', () => {
    const codes = (o: unknown, c = {}) => validateObservation(o, { now: NOW, ...c }).issues.map(i => i.code);
    expect(codes(obs({ unit: 'parsec' }))).toContain('unit_unknown');
    expect(codes(obs({ value: -1 }))).toContain('impossible_negative_value');
    expect(codes(obs({ type: 'temperature_observation', value: 99, unit: 'C' }))).toContain(
      'outside_earth_surface_extremes',
    );
    expect(codes(obs({ type: 'river_discharge', basis: 'modelled', unit: 'm3/s' }))).toContain(
      'basis_not_allowed_for_type',
    ); // modelled never passes as gauge
    expect(codes(obs({ extra: 1 }))).toEqual(expect.arrayContaining([expect.stringMatching(/^schema:/)]));
  });
  it('never fabricates an observation time and requires forecast validity', () => {
    expect(
      validateObservation(obs({ observedAt: undefined }), { now: NOW }).issues.map(i => i.code),
    ).toContain('observation_missing_time');
    expect(
      validateObservation(obs({ type: 'rainfall_forecast', basis: 'forecast', observedAt: undefined }), {
        now: NOW,
      }).issues.map(i => i.code),
    ).toContain('forecast_missing_validity');
  });
  it('flags future and inconsistent timestamps; applies only dataset-defined bounds', () => {
    expect(
      validateObservation(obs({ observedAt: '2026-12-11T12:00:00Z' }), { now: NOW }).issues.map(i => i.code),
    ).toContain('observed_in_future');
    expect(
      checkTimes({ observedAt: '2026-12-10T11:00:00Z', publishedAt: '2026-12-10T09:00:00Z' }, NOW).map(
        i => i.code,
      ),
    ).toContain('observed_after_published');
    expect(validateObservation(obs({ value: 500 }), { now: NOW }).ok).toBe(true); // no invented threshold
    expect(
      validateObservation(obs({ value: 500 }), { now: NOW, bounds: { max: 400 } }).issues.map(i => i.code),
    ).toContain('above_dataset_bound');
  });
  it('rejects invalid coordinates', () => {
    expect(validateObservation(obs({ lng: 80, lat: 95 }), { now: NOW }).ok).toBe(false);
  });
  it('detects conflicts, stable hashes, schema changes and staleness', () => {
    expect(isConflict({ value: 1 }, { value: 2 })).toBe(true);
    expect(isConflict({ value: 1 }, { value: 1 })).toBe(false);
    expect(isConflict(null, { value: 1 })).toBe(false);
    expect(stableHash({ a: 1, b: [2, { c: 3, d: 4 }] })).toBe(stableHash({ b: [2, { d: 4, c: 3 }], a: 1 }));
    expect(schemaFingerprint({ a: 1, b: 'x' })).toBe(schemaFingerprint({ b: 'y', a: 2 }));
    expect(schemaFingerprint({ a: 1 })).not.toBe(schemaFingerprint({ a: '1' }));
    expect(isStale('2026-12-10T11:00:00Z', null, null, NOW)).toBe('stale');
    expect(isStale('2026-12-10T13:00:00Z', null, null, NOW)).toBe('current');
    expect(isStale(null, '2026-12-10T11:00:00Z', 7200, NOW)).toBe('current');
    expect(isStale(null, '2026-12-10T08:00:00Z', 7200, NOW)).toBe('stale');
    expect(isStale(null, '2026-12-10T08:00:00Z', null, NOW)).toBe('unknown'); // no window => unknown, never defaulted
  });
});
