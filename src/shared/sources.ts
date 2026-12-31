/** What the state of a source means, in the order it is shown. */
export const STATES = {
  working: ['Answered recently', 'It answered this server on time. Pages show its data with the time.'],
  copy: [
    'Stored copy, in date',
    'Not asked since the server last started. Pages show the stored answer with its time until it is due again.',
  ],
  old: ['Older copy', 'The last answer is older than usual. It is asked again when a page needs it.'],
  idle: ['No answer yet', 'This server has no answer from it on record, so it is not counted as working.'],
  failed: ['Not answering', 'The last request failed. Pages say so, or show the last copy with its time.'],
  past: [
    'Past files only',
    'Files that were downloaded once for research. They never show the present, and most are not on this website.',
  ],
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
  lastAttemptAt: string | null;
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
        : h.lastAttemptAt
          ? 'working'
          : 'copy';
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
        : /POWER/i.test(name)
          ? 'soil'
          : undefined;
/** Registered files that the dataset library already lists with their counts. */
export const IN_LIBRARY = /IBTrACS|Tsunami Database|NCS earthquake|ComCat|FIRMS|OpenStreetMap/i;
/** Registered files that are built into the maps every visitor sees. */
export const IN_MAPS = /OpenStreetMap|GLO-30/i;
/** Where each live source is used. */
export const LIVE_USE: Record<string, string> = {
  weather: 'Weather now, the 7-day outlook and the state map',
  gfs: 'Forecast for the place itself, also in the hills, and our own rain, heat and thunder forecasts',
  airport: 'Measured temperature near an airport, and checking our forecasts',
  soil: 'How dry the soil was, beside earlier years',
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
/** Where each live source reaches, and what its answers leave out. */
export const LIVE_COVER: Record<string, readonly [string, string]> = {
  weather: ['All of Tamil Nadu, 7 days ahead', 'Complete for each place asked'],
  gfs: ['All of Tamil Nadu, 7 days ahead', 'One run a day; a missed day is not filled in'],
  airport: ['Six airports, and places within 30 km at a like height', 'No airport speaks for the hills'],
  soil: ['All of Tamil Nadu since 1991', 'Complete, but calculated and one to two months late'],
  gauge: ['All of India in squares of about 50 km', 'One map a day, 1 to 2 days late'],
  station: ['12 stations in and near Tamil Nadu', 'Days are missing, most often dry ones'],
  archive: ['All of Tamil Nadu since 1940', 'Complete, but calculated and about 5 days late'],
  air: ['All of Tamil Nadu', 'Complete, but calculated'],
  river: ['7 rivers of Tamil Nadu', 'Dam releases are not in it'],
  marine: ['Sea off the coast, 7 days ahead', 'No answer for places inland'],
  gibs: ['All of Tamil Nadu, daily since 2000', 'Clouds hide the ground on many days'],
  sentinel: ['All of Tamil Nadu since 2015', 'One picture every few days; clouds hide the ground'],
  fire: ['All of Tamil Nadu, last 7 days', 'Fires under clouds or between passes are missed'],
  quake: ['India and its seas', 'Small earthquakes are often missing'],
  gdacs: ['Whole world, larger events only', 'Local events are not listed'],
};
/** How far the newest data lie behind the moment of the request. The time of an answer is not the time of a measurement. */
export const LIVE_AGE: Record<string, string> = {
  weather: 'Forecast, worked out anew several times a day',
  gfs: 'Forecast, from the run of midnight UTC',
  airport: 'Measured, usually within the last hour or two',
  soil: 'Calculated for days one to two months ago',
  gauge: 'Measured 1 to 2 days earlier',
  station: 'Measured days earlier; some days never arrive',
  archive: 'Calculated for days up to about 5 days ago',
  air: 'Calculated for the present hour',
  river: 'Calculated once a day',
  marine: 'Forecast, worked out anew several times a day',
  gibs: 'Seen the same day or the day before',
  sentinel: 'Seen on the date shown with each picture, often days ago',
  fire: 'Seen some hours earlier',
  quake: 'Measured; new earthquakes appear after some minutes',
  gdacs: 'Alerts; each carries its own date',
};
/** The hazards each live source says something about. */
export const LIVE_HAZARD: Record<string, readonly string[]> = {
  weather: ['Rain and flood', 'Heat', 'Wind and cyclone', 'Fire', 'Drought'],
  gfs: ['Rain and flood', 'Heat', 'Thunderstorm'],
  airport: ['Heat', 'Thunderstorm'],
  soil: ['Drought'],
  gauge: ['Rain and flood'],
  station: ['Heat', 'Rain and flood'],
  archive: ['Drought', 'Fire'],
  air: ['Air quality'],
  river: ['Rain and flood'],
  marine: ['Sea'],
  gibs: ['Rain and flood', 'Fire'],
  sentinel: ['Rain and flood'],
  fire: ['Fire'],
  quake: ['Earthquake'],
  gdacs: ['Wind and cyclone', 'Rain and flood', 'Earthquake'],
};
/** What happens to the pages when a live source does not answer. */
export const LIVE_FALLBACK: Record<string, string> = {
  weather: 'Your browser asks Open-Meteo itself. A saved copy stands in for at most 6 hours.',
  gfs: 'No other source. The chance of rain, heat and thunder is left out.',
  airport: 'No other source. The measured temperature is left out.',
  soil: 'No other source. The soil sentence is left out.',
  gauge: 'No other source. The forecast stays pending.',
  station: 'No other source. The forecast stays pending.',
  archive: 'No other source. The drought and forest fire figures are left out.',
  air: 'A saved copy for at most 6 hours, then nothing.',
  river: 'A saved copy for at most 2 days, then nothing.',
  marine: 'A saved copy for at most 12 hours, then nothing.',
  gibs: 'No other source. The satellite picture is left out.',
  sentinel: 'No other source. The satellite picture is left out.',
  fire: 'A saved copy for at most 1 day, then nothing.',
  quake: 'A saved copy for at most 1 day, then nothing.',
  gdacs: 'A saved copy for at most 12 hours, then nothing.',
};
/** Short codes of the last request, in words. */
export const REQUEST: Record<string, string> = {
  timeout: 'The source did not answer in time',
  network_error: 'The source could not be reached',
  http_429: 'The source asked us to wait: too many requests',
  http_403: 'The source refused this server',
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
