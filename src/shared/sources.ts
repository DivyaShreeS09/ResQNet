/** What the state of a source means, in the order it is shown. */
export const STATES = {
  working: ['Working', 'Answered recently. Pages show its data with the time.'],
  old: ['Older copy', 'The last answer is older than usual. It is asked again when a page needs it.'],
  idle: ['Asked when needed', 'Not asked since the server last started. This is not a fault.'],
  failed: ['Not answering', 'The last request failed. Pages say so, or show the last copy with its time.'],
  past: ['Past files only', 'Files that were downloaded once for research. They never show the present.'],
  permission: [
    'Needs permission or a key',
    'The data exist, but may not be used here until the owner agrees.',
  ],
  blocked: ['Refuses automatic access', 'The site turned our requests away. This is respected.'],
  none: ['No data feed found', 'Only a website was found. No file or service that a computer can read.'],
} as const;
export type State = keyof typeof STATES;

interface Live {
  lastError: string | null;
  lastSuccessAt: string | null;
  everyMin: number;
}
export const stateOfLive = (h: Live, now: number): State =>
  h.lastError
    ? 'failed'
    : !h.lastSuccessAt
      ? 'idle'
      : now - Date.parse(h.lastSuccessAt) > h.everyMin * 3 * 60_000
        ? 'old'
        : 'working';
export const stateOfRegistered = (access: string, licence: string): State =>
  access === 'blocked'
    ? 'blocked'
    : licence === 'permission_required' || access === 'requires_credentials' || access === 'requires_approval'
      ? 'permission'
      : access === 'dataset_accessible'
        ? 'past'
        : 'none';
/** The same provider stands in both lists when its files were also downloaded once. It is counted once, as the live source. */
export const twinOf = (name: string): string | undefined =>
  /USGS earthquake/i.test(name)
    ? 'quake'
    : /FIRMS/i.test(name)
      ? 'fire'
      : /Sentinel-1 and Sentinel-2/i.test(name)
        ? 'sentinel'
        : undefined;
/** Where each live source is used. */
export const LIVE_USE: Record<string, string> = {
  weather: 'Weather now, the 7-day outlook and the state map',
  gfs: 'Our own rain, heat and thunder forecasts',
  airport: 'Checking temperature and thunder forecasts at four airports',
  gauge: 'Checking rain forecasts',
  station: 'Checking temperature forecasts',
  archive: 'Past weather, drought and forest fire chance',
  air: 'Air quality on the weather page',
  river: 'Modelled river flow',
  marine: 'Waves and sea level',
  gibs: 'Daily satellite pictures',
  sentinel: 'Detailed satellite pictures, water and plant maps',
  fire: 'Heat seen by satellites and forest fire chance',
  quake: 'Recent and past earthquakes',
  gdacs: 'Active cyclones and other world alerts',
};
/** What a registered source holds or would give if it could be used. First match counts. */
export const WOULD_GIVE: [RegExp, string][] = [
  [/SACHET/i, 'Official warnings of all agencies. The most important missing source.'],
  [/IMD|Meteorological/i, 'Official forecasts, heat waves and cyclone tracks'],
  [/INCOIS/i, 'Official tsunami, wave and storm surge warnings'],
  [/dam /i, 'List of dams, without water levels or releases'],
  [/CFM-DSS|Chennai Flood/i, 'Official flood forecasts for Chennai'],
  [/CWC|WRIS|Water Resources/i, 'River levels and danger marks'],
  [/river (water )?(level|discharge)/i, 'Past river readings of Tamil Nadu gauges'],
  [/rainfall|air temperature/i, 'Past readings of Tamil Nadu rain and temperature gauges'],
  [/relief/i, 'Relief centres of Chennai'],
  [
    /boundar|ward|Village|Survey of India|LGD|Local Government/i,
    'Official borders and codes of districts, wards and villages',
  ],
  [/Census|Economics/i, 'Population and district statistics'],
  [/Seismology|earthquake/i, 'Earthquake list'],
  [/Geological/i, 'Landslide list and geology'],
  [/Tsunami/i, 'Past tsunami heights'],
  [/IBTrACS/i, 'Past cyclone tracks'],
  [/POWER/i, 'Modelled past climate of five cities'],
  [/GLO-30|elevation/i, 'Ground heights, land cover and past surface water around Chennai'],
  [/OpenStreetMap/i, 'Streets, places and hospitals drawn by volunteers'],
  [/Fire and Rescue/i, 'Fire stations and fire records'],
  [/Forest/i, 'Forest fire records'],
  [/Health/i, 'Hospitals, beds and disease reports'],
  [/Highways/i, 'Road closures'],
  [/Police/i, 'Police stations and road closures'],
  [/Pollution/i, 'Air and water quality'],
  [/Bhuvan|NRSC/i, 'Indian satellite flood maps'],
  [/Corporation|CMDA|GIS/i, 'City maps, drains and facilities'],
  [/data\.gov|OGD/i, 'Open government files'],
  [/NIDM|Disaster Management/i, 'Disaster records and plans'],
];
