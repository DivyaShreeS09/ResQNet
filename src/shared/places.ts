import { type TwinData } from './simulation.js';

const R = 6371008.8,
  rad = Math.PI / 180;
/** Straight-line distance on a sphere. */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const s =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
/** Index of the ground-height cell that holds a point, or -1 outside the held area. */
export const cellAt = (d: TwinData, lat: number, lng: number) => {
  const x = Math.floor((lng - d.west) / d.stepDeg),
    y = Math.floor((d.north - lat) / d.stepDeg);
  return x < 0 || y < 0 || x >= d.width || y >= d.height ? -1 : y * d.width + x;
};

/** Kinds of mapped place, with one fixed colour each. Shared by the map and the 3D view. */
export const PLACE_KINDS: Record<string, { label: string; colour: string }> = {
  hospital: { label: 'Hospitals', colour: '#e87ba4' },
  police: { label: 'Police stations', colour: '#6da7ec' },
  fire_station: { label: 'Fire stations', colour: '#eb6834' },
  power_substation: { label: 'Power substations', colour: '#eda100' },
  power_plant: { label: 'Power plants', colour: '#c9a7f5' },
};
export const MAPPED = 'Mapped by OpenStreetMap volunteers. A place may be closed, moved or missing.';

/** Head towns of the 38 districts of Tamil Nadu, for choosing a place and for the state weather map. Positions are approximate town centres, not boundaries. */
export const TOWNS: readonly [name: string, lat: number, lng: number][] = [
  ['Chennai', 13.0827, 80.2707],
  ['Ariyalur', 11.1401, 79.0786],
  ['Chengalpattu', 12.6819, 79.9888],
  ['Coimbatore', 11.0168, 76.9558],
  ['Cuddalore', 11.748, 79.7714],
  ['Dharmapuri', 12.1277, 78.1579],
  ['Dindigul', 10.3673, 77.9803],
  ['Erode', 11.341, 77.7172],
  ['Kallakurichi', 11.7383, 78.9639],
  ['Kancheepuram', 12.8342, 79.7036],
  ['Karur', 10.9601, 78.0766],
  ['Krishnagiri', 12.5186, 78.2137],
  ['Madurai', 9.9252, 78.1198],
  ['Mayiladuthurai', 11.1035, 79.655],
  ['Nagapattinam', 10.7672, 79.8449],
  ['Nagercoil', 8.1833, 77.4119],
  ['Namakkal', 11.2189, 78.1674],
  ['Perambalur', 11.2342, 78.8807],
  ['Pudukkottai', 10.3833, 78.8001],
  ['Ramanathapuram', 9.3639, 78.8395],
  ['Ranipet', 12.9272, 79.333],
  ['Salem', 11.6643, 78.146],
  ['Sivaganga', 9.8433, 78.4809],
  ['Tenkasi', 8.9594, 77.3161],
  ['Thanjavur', 10.787, 79.1378],
  ['Theni', 10.0104, 77.4768],
  ['Thoothukudi', 8.7642, 78.1348],
  ['Tiruchirappalli', 10.7905, 78.7047],
  ['Tirunelveli', 8.7139, 77.7567],
  ['Tirupathur', 12.495, 78.5678],
  ['Tiruppur', 11.1085, 77.3411],
  ['Tiruvallur', 13.1231, 79.9119],
  ['Tiruvannamalai', 12.2253, 79.0747],
  ['Tiruvarur', 10.7661, 79.6344],
  ['Udhagamandalam', 11.4102, 76.695],
  ['Vellore', 12.9165, 79.1325],
  ['Viluppuram', 11.9401, 79.4861],
  ['Virudhunagar', 9.568, 77.9624],
];
/** Districts whose name differs from their head town. */
export const DISTRICT: Record<string, string> = {
  Nagercoil: 'Kanniyakumari',
  Udhagamandalam: 'The Nilgiris',
};
/** Points on rivers for the modelled daily discharge. Each value is for a model square of about 5 km, not for a gauge. */
export const RIVERS: readonly [river: string, place: string, lat: number, lng: number][] = [
  ['Adyar', 'Chennai', 13.02, 80.18],
  ['Kosasthalaiyar', 'Tiruvallur', 13.18, 80.12],
  ['Palar', 'Chengalpattu', 12.6, 79.95],
  ['Cauvery', 'Tiruchirappalli', 10.84, 78.7],
  ['Vaigai', 'Madurai', 9.93, 78.12],
  ['Thamirabarani', 'Tirunelveli', 8.73, 77.71],
  ['Ponnaiyar', 'Cuddalore', 11.78, 79.72],
];

/** Groups of OpenStreetMap places a person can look for. `colour` marks them on the map in both looks. */
export const NEARBY = {
  hospital: { label: 'Hospitals', colour: '#e05561' },
  clinic: { label: 'Clinics and doctors', colour: '#e58a93' },
  pharmacy: { label: 'Pharmacies', colour: '#2fa37a' },
  police: { label: 'Police stations', colour: '#5a7fd6' },
  fire_station: { label: 'Fire stations', colour: '#eb6834' },
  fuel: { label: 'Petrol stations', colour: '#b98a2f' },
  shop: { label: 'Shops and markets', colour: '#a77bd6' },
  food: { label: 'Food', colour: '#c9805a' },
  bank: { label: 'Banks and cash machines', colour: '#6f8f4e' },
  school: { label: 'Schools', colour: '#4f9bd9' },
  college: { label: 'Colleges', colour: '#3c78b0' },
  community: { label: 'Community halls and public offices', colour: '#3aa6a0' },
  bus: { label: 'Bus stops', colour: '#7d8fa3' },
  rail: { label: 'Railway and metro stations', colour: '#8f5aa8' },
  park: { label: 'Parks', colour: '#5b9a45' },
  worship: { label: 'Places of worship', colour: '#a08a6a' },
  water_point: { label: 'Drinking water', colour: '#27a4c8' },
} as const;
/** Volunteers also tag eye, skin, tooth, physiotherapy and traditional-medicine centres as hospitals. They stay on the map and in search, but are never offered as the nearest hospital.
 * Read by PostgreSQL and by the browser. shortcut: goes by the name only; replace it when an official list of emergency hospitals can be used. */
export const NOT_EMERGENCY =
  'physio|dental|dentist|skin|cosmet|derma|hair|eye|netral|nethra|optic|siddha|sidha|vaidya|ayur|homeo|homoeo|unani|veterin|animal|fertil|ivf|women|children|child h|cancer|oncolog|urolog|kidney|diabet|acupunct|naturopath|addict|rehab|psychi|slimming|blood bank|^(?!.*hospital).*(diagnos|scan |laborat)';
/** The volunteer map sometimes tags an office or a police station as a hospital. These are left out of hospital results. */
export const NOT_A_HOSPITAL =
  '^(?!.*(hospital|clinic|health|மருத்துவ)).*(office|commissioner|police station|fire station)';
const special = new RegExp(NOT_EMERGENCY, 'i');
export const emergencyLikely = (name: string | null | undefined) => !name || !special.test(name);
/** Sorts a mapped hospital by its map tags first and its name second. Null when neither says anything. Used when the map is loaded (scripts/data/import-places.mjs). */
export type Care = 'emergency' | 'public' | 'basic' | 'special';
export function careOf(
  name: string | null | undefined,
  tag: Record<string, string | undefined> = {},
): Care | null {
  const n = name ?? '',
    spec = (tag['healthcare:speciality'] ?? '').toLowerCase(),
    who = `${tag['operator:type'] ?? ''} ${tag.operator ?? ''}`;
  if (
    !emergencyLikely(n) ||
    (spec && !/general|multi|community|emergency|trauma|accident|surgery|cardio/.test(spec))
  )
    return 'special';
  if (tag.emergency === 'yes') return 'emergency';
  if (tag.emergency === 'no') return 'special';
  if (
    /primary health|\bu?phc\b|health (sub-? ?)?cent|dispensary|nursing home|\bclinic\b|maternity|sub-? ?cent(re|er)|ஆரம்ப சுகாதார/i.test(
      n,
    )
  )
    return 'basic';
  if (/\bE\.? ?S\.? ?I\b|railway|prison|jail|police|leprosy|\btb\b|tubercul|sanator|mental/i.test(n))
    return null;
  return /\bgov(t|\w*ment)?\b|\bG\.? ?H\.?(\s|$)|அரசு|head ?quarters hospital|\bta?h?[la]+u[kq]a?(?:h)? .*hospital|district .*hospital/i.test(
    n,
  ) || /gov(t|ern)|department of (health|medical)/i.test(who)
    ? 'public'
    : null;
}
/** Volunteers sometimes copy the PIN code of another region. One that disagrees with all its neighbours is left out, not corrected. */
export function withoutOddPins<T extends { address: string | null }>(rows: T[]): T[] {
  const region = (r: T) => /(?<!\d)([1-9]\d)\d ?\d{3}(?!\d)/.exec(r.address ?? '')?.[1],
    seen = rows.map(region).filter(Boolean),
    usual = [...new Set(seen)].find(p => seen.filter(x => x === p).length * 2 > seen.length);
  if (seen.length < 4 || !usual) return rows;
  return rows.map(r => {
    const own = region(r);
    return own && own !== usual
      ? {
          ...r,
          address:
            r
              .address!.replace(/,?\s*(?<!\d)[1-9]\d{2} ?\d{3}(?!\d)/, '')
              .replace(/^[,\s]+/, '')
              .trim() || null,
        }
      : r;
  });
}
/** Of several far places with one name, the quarter of a district town is meant more often than a hamlet. */
export const quartersFirst = <
  T extends { kind: string; same?: boolean; metres: number | null; town?: { km: number } | null },
>(
  rows: T[],
): T[] => {
  const far = (r: T) => r.kind === 'locality' && r.same && (r.metres ?? 0) > 50_000,
    group = rows.filter(far),
    sorted = [...group.filter(r => (r.town?.km ?? 99) <= 5), ...group.filter(r => (r.town?.km ?? 99) > 5)];
  let i = 0;
  return rows.map(r => (far(r) ? sorted[i++] : r));
};
export const CARE = {
  emergency: 'Marked as taking emergencies',
  public: 'Government hospital',
  basic: 'Small centre: basic care',
  special: 'Special care only',
} as const;
export type NearbyKind = keyof typeof NEARBY;
export interface PlaceHit {
  id: string;
  kind: string;
  detail: string | null;
  name: string;
  nameTa: string | null;
  address: string | null;
  phone: string | null;
  hours: string | null;
  lat: number;
  lng: number;
  metres: number | null;
  area?: string | null;
  /** The nearest district head town and the straight distance to it. */
  town?: { name: string; km: number };
  care?: Care | null;
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** The volunteer map often draws one hospital twice, as a point and as a building. Same name within 250 m counts as one; the entry that says more is kept. */
export function oneEach<
  T extends Pick<PlaceHit, 'kind' | 'name' | 'lat' | 'lng' | 'address' | 'phone' | 'care'>,
>(rows: T[]): T[] {
  const kept: T[] = [],
    says = (h: T) => +Boolean(h.phone) + +Boolean(h.address) + +Boolean(h.care);
  for (const h of rows) {
    const i = kept.findIndex(
      k =>
        k.kind === h.kind &&
        !nameless(h.name) &&
        plain(k.name) === plain(h.name) &&
        metres(k.lat, k.lng, h.lat, h.lng) < 250,
    );
    if (i < 0) kept.push(h);
    else if (says(h) > says(kept[i])) kept[i] = h;
  }
  return kept;
}
/** A name that is only the word itself is no name. */
export const nameless = (name: string) => /^(hospital|clinic|மருத்துவமனை|unnamed)$/i.test(name.trim());
/** Names in the event records that are not head towns, or are spelt another way. */
const ALSO: typeof TOWNS = [
  ['Kanyakumari', 8.0883, 77.5385],
  ['Kalpakkam', 12.5238, 80.1568],
  ['Puducherry', 11.9416, 79.8083],
  ['Villupuram', 11.9401, 79.4861],
];
/** Nearest district head town. It tells places of one name apart; it is not the district, because no official border may be used. */
export function nearTown(lat: number, lng: number) {
  const [name, m] = [...TOWNS, ALSO[2]]
    .map(x => [x[0], metres(lat, lng, x[1], x[2])] as const)
    .reduce((a, b) => (b[1] < a[1] ? b : a));
  return { name, km: Math.round(m / 1000) };
}
/** Everyday and older names of towns, and spellings people type, with the name the map uses. */
const CALLED: Record<string, string> = Object.fromEntries(
  (
    [
      ['udhagamandalam', 'ooty|ootty|ooti|udhagai|udagamandalam|ootacamund|ஊட்டி|உதகை|உதகமண்டலம்'],
      [
        'tiruchirappalli',
        'trichy|tiruchi|tiruchy|trichi|thiruchi|thiruchirapalli|tiruchirapalli|tiruchirapally|திருச்சி|திருச்சிராப்பள்ளி',
      ],
      ['coimbatore', 'kovai|covai|coimbatur|கோவை|கோயமுத்தூர்|கோயம்பத்தூர்'],
      ['madurai', 'madhurai|mathurai'],
      ['chennai', 'madras|மெட்ராஸ்'],
      ['tirunelveli', 'nellai|thirunelveli|tinnevelly|நெல்லை'],
      ['thanjavur', 'tanjore|thanjai|தஞ்சை|தஞ்சாவூர்'],
      ['thoothukudi', 'tuticorin|thuthukudi|tuthukudi|தூத்துக்குடி'],
      ['ramanathapuram', 'ramnad|ramanadhapuram|ராமநாதபுரம்|இராமநாதபுரம்'],
      ['kanyakumari', 'kanniyakumari|cape comorin|kanyakumari|குமரி'],
      ['nagapattinam', 'nagappattinam|nagai|நாகை'],
      ['kancheepuram', 'kanchipuram|kanchi|காஞ்சி'],
      ['viluppuram', 'villupuram'],
      ['kodaikanal', 'kodai|kodaikkanal|kodaikannal|kodikanal|கொடை'],
      ['puducherry', 'pondicherry|pondy|பாண்டிச்சேரி'],
      ['coonoor', 'kunoor|cunoor|coonor'],
      [
        'thiyagaraya nagar',
        't nagar|t.nagar|t. nagar|thyagaraya nagar|theagaraya nagar|தி நகர்|தி. நகர்|தி.நகர்',
      ],
    ] as const
  ).flatMap(([name, also]) => also.split('|').map(a => [a, name])),
);
export const calledOnMap = (text: string) => CALLED[text] ?? text;
/** One town is sometimes mapped twice. The same name within 5 km counts as one; the first is kept. */
export const oneTown = <T extends { kind: string; name: string; lat: number; lng: number }>(rows: T[]) =>
  rows.filter(
    (h, i) =>
      h.kind !== 'locality' ||
      !rows
        .slice(0, i)
        .some(
          k =>
            k.kind === 'locality' &&
            plain(k.name) === plain(h.name) &&
            metres(k.lat, k.lng, h.lat, h.lng) < 5000,
        ),
  );
/** Kilometres to the nearest area an event record names; null when it names none we can place, such as "12 districts". */
export function areaKm(areas: string[], lat: number, lng: number) {
  const km = [...TOWNS, ...ALSO]
    .filter(x => areas.includes(x[0]))
    .map(x => metres(lat, lng, x[1], x[2]) / 1000);
  return km.length ? Math.min(...km) : null;
}
export const nearArea = (areas: string[], lat: number, lng: number) =>
  (areaKm(areas, lat, lng) ?? Infinity) < 60;
