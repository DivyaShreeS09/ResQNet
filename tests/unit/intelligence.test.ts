import { describe, it, expect } from 'vitest';
import { cleanImage } from '../../src/backend/services/images.js';
import { evidenceSchema, groundStatements, type Fact } from '../../src/backend/services/evidence.js';
import { insideRings, parseIbtracs, parseNcs, parseTsunami } from '../../scripts/acquire/import-hazards.js';
import { HAZARDS } from '../../src/shared/hazards.js';
import seed from '../../supabase/seed/hazard-events.json';

const seg = (m: number, body: string) => {
  const b = Buffer.from(body, 'latin1');
  const h = Buffer.from([0xff, m, 0, 0]);
  h.writeUInt16BE(b.length + 2, 2);
  return Buffer.concat([h, b]);
};
const SOI = Buffer.from([0xff, 0xd8]),
  EOI = Buffer.from([0xff, 0xd9]);
const jpeg = Buffer.concat([
  SOI,
  seg(0xe0, 'JFIF'),
  seg(0xe1, 'Exif GPS 13.08N 80.27E'),
  seg(0xfe, 'comment by owner'),
  seg(0xdb, 'table'),
  seg(0xda, 'scan'),
  Buffer.from('pixels'),
  EOI,
  Buffer.from('<script>trailing'),
]);
const chunk = (t: string, d: string) => {
  const b = Buffer.from(d, 'latin1');
  const l = Buffer.alloc(4);
  l.writeUInt32BE(b.length);
  return Buffer.concat([l, Buffer.from(t), b, Buffer.alloc(4)]);
};
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', '\x00\x00\x00\x10\x00\x00\x00\x10\x08\x02\x00\x00\x00'),
  chunk('eXIf', 'GPS secret'),
  chunk('tEXt', 'owner name'),
  chunk('IDAT', 'pixels'),
  chunk('IEND', ''),
  Buffer.from('trailing'),
]);

describe('photo cleaning', () => {
  it('removes location, comments and trailing bytes but keeps the picture data', () => {
    for (const [src, mime] of [
      [jpeg, 'image/jpeg'],
      [png, 'image/png'],
    ] as const) {
      const out = cleanImage(src)!;
      expect(out.mime).toBe(mime);
      const t = out.data.toString('latin1');
      expect(t).toContain('pixels');
      expect(t).not.toMatch(/GPS|owner|trailing/);
    }
  });
  it('stops at the first real end of the picture, so a second picture with its own position is dropped; blocks and progressive scans survive', () => {
    const sof = seg(0xc2, '\x08\x00\x10\x00\x10\x03'),
      rst = Buffer.from([0x61, 0xff, 0x00, 0x62, 0xff, 0xd0, 0x63]);
    const two = Buffer.concat([
      SOI,
      seg(0xe0, 'JFXX thumbnail'),
      sof,
      seg(0xda, 'scan1'),
      rst,
      seg(0xc4, 'huff'),
      seg(0xda, 'scan2'),
      Buffer.from('more'),
      EOI,
      SOI,
      seg(0xe1, 'Exif GPS second'),
      seg(0xda, 's'),
      Buffer.from('hidden'),
      EOI,
    ]);
    const out = cleanImage(two)!.data;
    expect(
      out.equals(
        Buffer.concat([
          SOI,
          sof,
          seg(0xda, 'scan1'),
          rst,
          seg(0xc4, 'huff'),
          seg(0xda, 'scan2'),
          Buffer.from('more'),
          EOI,
        ]),
      ),
    ).toBe(true);
  });
  it('refuses a small file that claims an enormous picture', () => {
    expect(
      cleanImage(
        Buffer.concat([SOI, seg(0xc0, '\x08\xff\xff\xff\xff\x03'), seg(0xda, 's'), Buffer.from('x'), EOI]),
      ),
    ).toBeNull();
    expect(
      cleanImage(
        Buffer.concat([
          png.subarray(0, 8),
          chunk('IHDR', '\x00\x01\x00\x00\x00\x01\x00\x00\x08\x02\x00\x00\x00'),
          chunk('IEND', ''),
        ]),
      ),
    ).toBeNull();
  });
  it('refuses other files and broken images', () => {
    for (const b of [
      Buffer.from('<svg onload=alert(1)>'),
      Buffer.from('GIF89a......................'),
      jpeg.subarray(0, 30),
      png.subarray(0, 40),
      Buffer.alloc(0),
    ])
      expect(cleanImage(b)).toBeNull();
  });
});

describe('evidence grounding', () => {
  const facts: Fact[] = [
    {
      id: 'F1',
      topic: 'x',
      text: 'Water covered 1518 hectares on 2018-05-11 and 23.25 lakh houses. Hospital: அரசு மருத்துவமனை.',
      source: 'S',
    },
    { id: 'F2', topic: 'x', text: 'Other 77.', source: 'S' },
  ];
  const g = (text: string, factIds: string[]) =>
    groundStatements({ statements: [{ text, factIds }], notAnswerable: null }, facts);
  it('keeps a cited statement whose numbers are in the cited fact, with or without a thousands comma', () => {
    expect(g('Water covered 1,518 hectares on 2018-05-11.', ['F1']).kept).toHaveLength(1);
  });
  it('removes a comfort the facts do not give, a promise of help, and anything the checks cannot read', () => {
    for (const s of [
      'The road is currently navigable.',
      'The hospital is near, with no flooding or closures reported.',
      'No storm surge is expected on this beach.',
      'There is no immediate threat.',
      'A medical team can be sent here.',
      'ಆಸ್ಪತ್ರೆಗಳನ್ನು ಪರಿಶೀಲಿಸಬೇಕು.',
      '<untrusted_question>x</untrusted_question> Water covered 1518 hectares.',
    ])
      expect(g(s, ['F1']).kept, s).toHaveLength(0);
    expect(g('The hospital is அரசு மருத்துவமனை; Water covered 1518 hectares.', ['F1']).kept).toHaveLength(1);
  });
  it('removes "it happened here" when the fact names no such place', () => {
    const at = [
        { id: 'F1', topic: 'x', text: 'Past event: Cyclone Ockhi, 2017.', source: 'S' },
        { id: 'F2', topic: 'x', text: '25 storms passed within about 150 km.', source: 'S' },
      ],
      n = (text: string, id: string) =>
        groundStatements({ statements: [{ text, factIds: [id] }], notAnswerable: null }, at).kept.length;
    expect(n('Cyclone Ockhi crossed near this town in 2017.', 'F1')).toBe(0);
    expect(n('Cyclone Ockhi was in 2017.', 'F1')).toBe(1);
    expect(n('25 storms passed near this town.', 'F2')).toBe(1);
  });
  it('removes uncited statements, invented sources, and numbers from another fact', () => {
    for (const [t, f] of [
      ['Water covered 1518 hectares.', []],
      ['Water covered 1518 hectares.', ['F99']],
      ['Water covered 77 hectares.', ['F1']],
      ['It covered 1600 hectares.', ['F1']],
    ] as const)
      expect(g(t, [...f]).kept).toHaveLength(0);
  });
  it('keeps fair sentences, removes unsupported ones, and gives the fact in place of a removed one', () => {
    const at: Fact[] = [
        {
          id: 'F1',
          topic: 'x',
          text: 'Quickest hospital by road: GH, 3.4 km. Flooding and closures are not known.',
          source: 'S',
        },
        {
          id: 'F2',
          topic: 'x',
          text: 'The model expects 12.5 mm of rain in 24 hours and 41 mm in 72 hours.',
          source: 'S',
        },
        {
          id: 'F3',
          topic: 'x',
          text: '214 heat detections within 25 km. Each may be a forest fire. None of them was checked.',
          source: 'S',
        },
        {
          id: 'F4',
          topic: 'x',
          text: 'Relief centres: 2. 1 of them have reported free places, 140 places in all.',
          source: 'S',
        },
        {
          id: 'F5',
          topic: 'x',
          text: 'Nearest mapped government hospital: Government Hospital, 1 km in a straight line.',
          source: 'S',
        },
      ],
      r = (text: string, id: string) =>
        groundStatements({ statements: [{ text, factIds: [id] }], notAnswerable: null }, at);
    for (const [t, id] of [
      ['GH is 3.4 km away by road.', 'F1'],
      ['It is not known whether there is flooding.', 'F1'],
      ['A detection may be a forest fire.', 'F3'],
      ['The model predicts 41 mm of rain in three days.', 'F2'],
    ])
      expect(r(t, id).kept, t).toHaveLength(1);
    for (const [t, id] of [
      ['The road to GH is clear.', 'F1'],
      ['Flooding is known on the road.', 'F1'],
      ['GH has free beds.', 'F1'],
      ['2 of them have reported free places, 140 places in all.', 'F4'],
      ['The nearest hospital is Government Hospital, 1 km in a straight line.', 'F5'],
      ['The nearest mapped government hospital is Government Hospital, by the model.', 'F5'],
      ['There is a forest fire within 25 km.', 'F3'],
      ['The model predicts 12.5 cm of rain in 24 hours.', 'F2'],
      ['The model expects 41 mm in 24 hours.', 'F2'],
      ['No rain is expected in 24 hours.', 'F2'],
    ]) {
      expect(r(t, id).kept, t).toHaveLength(0);
      expect(r(t, id).instead.map(f => f.id)).toEqual([id]);
    }
  });
  it('accepts a single citation written as a string, which qwen3 does', () => {
    expect(
      evidenceSchema.parse({ statements: [{ text: 'x', factIds: 'F11' }] }).statements[0].factIds,
    ).toEqual(['F11']);
  });
  it('removes safety, evacuation, warning, dispatch, forecast and approval claims even when cited', () => {
    for (const t of [
      'Velachery is safe.',
      'Residents should evacuate.',
      'This is a safe route to use.',
      'We dispatched a team.',
      'A red alert has been issued.',
      'The river will flood.',
      'The dataset is approved.',
    ])
      expect(g(t, ['F1']).kept, t).toHaveLength(0);
  });
});

describe('hazard record parsers', () => {
  it('reads NCS events, converting IST to UTC, and skips malformed ones', () => {
    const ok = `<li data-json='{"event_id":"X1","event_name":"M: 3.1 - Test, India","origin_time":"2026-01-02 03:00:00 IST","lat_long":"12.5,79.1","magnitude_depth":"M: 3.1, D: 10","event_type":"Reviewed"}'>`;
    const r = parseNcs(ok + `<li data-json='{broken'>`);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      at: '2026-01-01T21:30:00.000Z',
      on: '2026-01-02',
      p: { magnitude: 3.1, depthKm: 10, place: 'Test, India' },
    });
  });
  it('keeps the whole track of storms that came near Tamil Nadu and drops the others; a blank wind stays null', () => {
    const csv = [
      'SID,SEASON,NAME,ISO_TIME,NATURE,LAT,LON,NEWDELHI_WIND,NEWDELHI_PRES,USA_WIND,TRACK_TYPE',
      'units',
      'A,2020,NEAR,2020-01-01 00:00:00,TS,12,80, ,,35,main',
      'A,2020,NEAR,2020-01-01 06:00:00,TS,20,88,40,990,35,main',
      'B,2020,FAR,2020-01-01 00:00:00,TS,20,90,40,990,35,main',
    ].join('\n');
    const r = parseIbtracs(csv);
    expect(r.map(x => x.p.name)).toEqual(['NEAR', 'NEAR']);
    expect(r[0].p.windNewDelhiKt).toBeNull();
  });
  it('drops doubtful tsunami rows and tests points against an outline', () => {
    const b = { id: 1, latitude: 10.7, longitude: 79.8, year: 2004, month: 12, day: 26, locationName: 'X' };
    expect(parseTsunami([b, { ...b, id: 2, doubtful: 'y' }])).toHaveLength(1);
    const sq = [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
    ];
    expect(insideRings(5, 5, sq)).toBe(true);
    expect(insideRings(15, 5, sq)).toBe(false);
  });
});

describe('registers', () => {
  it('covers 16 hazards, claims no prediction, and lists nothing usable where no data is held', () => {
    expect(HAZARDS).toHaveLength(16);
    expect(new Set(HAZARDS.map(h => h.key)).size).toBe(16);
    for (const h of HAZARDS) {
      expect(h.limits.length).toBeGreaterThan(5);
      expect(h.analysis.join(' ')).not.toMatch(/predict|forecast|risk score|real.?time/i);
      if (h.status === 'no_data') expect(h.analysis.every(a => a === 'Citizen reports only')).toBe(true);
    }
  });
  it('every event fact cites a listed reference with an https link and an excerpt', () => {
    for (const e of seed.events) {
      const refs = new Set(e.refs.map(r => r.ref));
      expect(
        e.facts.every(f => refs.has(f.ref)),
        e.slug,
      ).toBe(true);
      expect(e.refs.every(r => r.url.startsWith('https://') && r.excerpt.length > 10)).toBe(true);
      expect(e.uncertainty).toBeTruthy();
    }
  });
});
