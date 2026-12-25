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
const special = new RegExp(NOT_EMERGENCY, 'i');
export const emergencyLikely = (name: string | null | undefined) => !name || !special.test(name);
/** Sorts a mapped hospital by its map tags first and its name second. Null when neither says anything. Used when the map is loaded (scripts/acquire/import-places.mjs). */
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
  care?: Care | null;
}
