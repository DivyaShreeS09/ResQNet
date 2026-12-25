/** Groups of OpenStreetMap places a person can look for. `colour` marks them on the map in both looks. */
export const NEARBY = {
  hospital: { label: 'Hospitals', colour: '#e05561' }, clinic: { label: 'Clinics and doctors', colour: '#e58a93' }, pharmacy: { label: 'Pharmacies', colour: '#2fa37a' }, police: { label: 'Police stations', colour: '#5a7fd6' }, fire_station: { label: 'Fire stations', colour: '#eb6834' },
  fuel: { label: 'Petrol stations', colour: '#b98a2f' }, shop: { label: 'Shops and markets', colour: '#a77bd6' }, food: { label: 'Food', colour: '#c9805a' }, bank: { label: 'Banks and cash machines', colour: '#6f8f4e' }, school: { label: 'Schools', colour: '#4f9bd9' }, college: { label: 'Colleges', colour: '#3c78b0' },
  community: { label: 'Community halls and public offices', colour: '#3aa6a0' }, bus: { label: 'Bus stops', colour: '#7d8fa3' }, rail: { label: 'Railway and metro stations', colour: '#8f5aa8' }, park: { label: 'Parks', colour: '#5b9a45' }, worship: { label: 'Places of worship', colour: '#a08a6a' }, water_point: { label: 'Drinking water', colour: '#27a4c8' },
} as const;
/** Volunteers also tag eye, skin, tooth, physiotherapy and traditional-medicine centres as hospitals. They stay on the map and in search, but are never offered as the nearest hospital.
 * Read by PostgreSQL and by the browser. shortcut: goes by the name only; replace it when an official list of emergency hospitals can be used. */
export const NOT_EMERGENCY = 'physio|dental|dentist|skin|cosmet|derma|hair|eye|netral|optic|siddha|sidha|vaidya|ayur|homeo|homoeo|unani|veterin|animal|fertil|ivf|acupunct|naturopath|addict|rehab|psychi|slimming|blood bank|^(?!.*hospital).*(diagnos|scan |laborat)';
const special = new RegExp(NOT_EMERGENCY, 'i'); export const emergencyLikely = (name: string | null | undefined) => !name || !special.test(name);
export type NearbyKind = keyof typeof NEARBY;
export interface PlaceHit { id: string; kind: string; detail: string | null; name: string; nameTa: string | null; address: string | null; phone: string | null; hours: string | null; lat: number; lng: number; metres: number | null; area?: string | null }
