/** Datasets this website holds and uses. Counts of stored records come from the server; `fixed` ones are files of the public repository, checked by a unit test. */
export interface LibraryItem {
  key: string;
  name: string;
  provider: string;
  url: string;
  covers: string;
  fields: string;
  licence: string;
  limits: string;
  use: string;
  to: string;
  hazards: readonly string[];
  kind: 'record' | 'map' | 'test' | 'own';
  /** What the count is of. */
  unit: string;
  /** Which values can be missing; the server counts them. */
  gap?: string;
  fixed?: { n: number; from: string; to: string; file: string };
}
export interface LibraryCount {
  n: number;
  from: string | null;
  to: string | null;
  missing: number | null;
}
export const KINDS: Record<LibraryItem['kind'], string> = {
  record: 'Past events',
  map: 'Map',
  own: 'Our forecasts',
  test: 'Tests of our methods',
};
const TEST = {
  url: 'https://github.com/DivyaShreeS09/ResQNet/tree/main/docs/evaluation',
  covers: 'Tamil Nadu',
  licence: 'Open files, listed under each provider. Our calculations are in the public repository.',
  use: 'Shows how far a forecast can be trusted',
  to: '/app/recover/outcomes',
  kind: 'test',
  unit: 'forecast days',
} as const;
export const LIBRARY: readonly LibraryItem[] = [
  {
    key: 'cyclone',
    name: 'Cyclone tracks of the North Indian Ocean',
    provider: 'NOAA, IBTrACS version 4',
    url: 'https://www.ncei.noaa.gov/products/international-best-track-archive',
    covers: 'Bay of Bengal, Arabian Sea and coasts',
    fields: 'Position every 3 hours, name, wind in knots, pressure in hPa',
    licence: 'Open, with credit',
    limits: 'Storms before 1980 often have no measured wind, and some are missing.',
    use: 'Past disasters, agents, cyclone scenario',
    to: '/app/hazards/timeline',
    hazards: ['Wind and cyclone'],
    kind: 'record',
    unit: 'positions',
    gap: 'without a wind value',
  },
  {
    key: 'fire',
    name: 'Heat seen by satellite',
    provider: 'NASA, VIIRS sensor on Suomi NPP (FIRMS archive)',
    url: 'https://firms.modaps.eosdis.nasa.gov',
    covers: 'Tamil Nadu and its borders',
    fields: 'Point, day, radiative power in MW, confidence',
    licence: 'Open, with credit',
    limits: 'Many points are crop burning or factories, not forest fires. Clouds hide fires.',
    use: 'Agents, forest fire chance',
    to: '/app/hazards/weather',
    hazards: ['Fire'],
    kind: 'record',
    unit: 'detections',
    gap: 'without a power value',
  },
  {
    key: 'quake-usgs',
    name: 'Earthquakes, US list',
    provider: 'US Geological Survey, ComCat',
    url: 'https://earthquake.usgs.gov',
    covers: 'South India and the seas around it',
    fields: 'Time, place, depth in km, magnitude',
    licence: 'Public domain',
    limits: 'Small and old earthquakes are often missing.',
    use: 'Past disasters, agents',
    to: '/app/hazards/timeline',
    hazards: ['Earthquake'],
    kind: 'record',
    unit: 'earthquakes',
    gap: 'without a magnitude',
  },
  {
    key: 'quake-ncs',
    name: 'Earthquakes, Indian list',
    provider: 'National Center for Seismology, India',
    url: 'https://seismo.gov.in',
    covers: 'South India and the seas around it',
    fields: 'Time, place, depth in km, magnitude',
    licence: 'Reuse is allowed with credit by the site policy',
    limits: 'Starts in 2019 here. Not loaded on every server.',
    use: 'Past disasters, agents',
    to: '/app/hazards/timeline',
    hazards: ['Earthquake'],
    kind: 'record',
    unit: 'earthquakes',
    gap: 'without a magnitude',
  },
  {
    key: 'tsunami',
    name: 'Measured tsunami heights',
    provider: 'NOAA Global Historical Tsunami Database',
    url: 'https://www.ngdc.noaa.gov/hazard/tsu_db.shtml',
    covers: 'Coast of Tamil Nadu and nearby',
    fields: 'Place, day, water height in m, distance inland',
    licence: 'Open, with credit',
    limits: 'Heights were surveyed after the event by different methods.',
    use: 'Agents',
    to: '/app/research/agents',
    hazards: ['Sea', 'Earthquake'],
    kind: 'record',
    unit: 'measurements',
    gap: 'without a height',
  },
  {
    key: 'events',
    name: 'Past disasters of Tamil Nadu, written up',
    provider: 'ResQNet, from the public pages named with each event',
    url: 'https://github.com/DivyaShreeS09/ResQNet',
    covers: 'Tamil Nadu',
    fields: 'Dates, places, facts with their source, what is uncertain',
    licence: 'Facts with their sources',
    limits: 'A short choice of large events, not a full history.',
    use: 'Past disasters, agents',
    to: '/app/hazards/timeline',
    hazards: ['Rain and flood', 'Wind and cyclone', 'Earthquake'],
    kind: 'record',
    unit: 'events',
  },
  {
    key: 'places',
    name: 'Places and streets of Tamil Nadu',
    provider: 'OpenStreetMap contributors',
    url: 'https://www.openstreetmap.org/copyright',
    covers: 'All of Tamil Nadu',
    fields: 'Name, Tamil name, kind, address, point',
    licence: 'ODbL 1.0',
    limits: 'Added by volunteers. A place may have moved or closed.',
    use: 'Search, map, hospitals, routes',
    to: '/app/maps/map',
    hazards: [],
    kind: 'map',
    unit: 'places',
    gap: 'without a Tamil name',
  },
  {
    key: 'hospitals',
    name: 'Hospitals of Tamil Nadu',
    provider: 'OpenStreetMap contributors',
    url: 'https://www.openstreetmap.org/copyright',
    covers: 'All of Tamil Nadu',
    fields: 'Name, address, kind of care where written, point',
    licence: 'ODbL 1.0',
    limits: 'Free beds are not known for any of them.',
    use: 'Hospitals, map, routes',
    to: '/app/prepare/hospitals',
    hazards: [],
    kind: 'map',
    unit: 'hospitals',
    gap: 'without an address',
  },
  {
    key: 'forecasts',
    name: 'Our stored forecasts',
    provider: 'ResQNet, from NOAA and Open-Meteo models',
    url: 'https://github.com/DivyaShreeS09/ResQNet',
    covers: '12 weather stations',
    fields: 'Rain in mm, highest temperature in °C, chances, what was measured later',
    licence: 'Open files, listed under each provider. Our calculations are in the public repository.',
    limits: 'Stored before the day and never changed. A day on which the server did not run is missing.',
    use: 'Forecast and outcome',
    to: '/app/recover/outcomes',
    hazards: ['Rain and flood', 'Heat', 'Thunderstorm'],
    kind: 'own',
    unit: 'forecasts',
    gap: 'without a measurement so far',
  },
  {
    ...TEST,
    key: 'test-rain',
    name: 'Test of the heavy rain chance',
    provider: 'NOAA daily rain map, three weather models',
    fields: 'Chance and measured rain in mm, 1 to 5 days ahead, 12 stations',
    limits: 'Only 27 heavy station-days, on 12 dates, one day ahead.',
    hazards: ['Rain and flood'],
    fixed: { n: 21336, from: '2025-10-01', to: '2026-12-20', file: 'rain-daily.json' },
  },
  {
    ...TEST,
    key: 'test-temperature',
    name: 'Test of the highest temperature',
    provider: 'NOAA GFS, NOAA weather stations',
    fields: 'Forecast and measured °C, up to 7 days ahead, 10 stations',
    limits: 'No hill station is among them.',
    hazards: ['Heat'],
    fixed: { n: 20556, from: '2025-10-01', to: '2026-12-20', file: 'temperature-daily.json' },
  },
  {
    ...TEST,
    key: 'test-thunder',
    name: 'Test of the thunder chance',
    provider: 'NOAA GFS, airport reports',
    fields: 'Chance and thunder reported, 4 airports',
    limits: 'Shows thunder at an airport, not lightning strikes.',
    hazards: ['Thunderstorm'],
    fixed: { n: 3540, from: '2025-10-01', to: '2026-12-20', file: 'thunder-daily.json' },
  },
  {
    ...TEST,
    key: 'test-forest',
    name: 'Test of the forest fire chance',
    provider: 'NASA heat archive, Open-Meteo past weather',
    fields: 'Chance and whether 5 or more hot spots were seen, 8 forests',
    limits: 'Hot spots stand in for fires. Nobody checked them on the ground.',
    hazards: ['Fire'],
    fixed: { n: 5848, from: '2024-01-01', to: '2025-12-31', file: 'fire-daily.json' },
  },
  {
    ...TEST,
    key: 'test-hills',
    name: 'Test of temperature in the hills',
    provider: 'NOAA GFS, NOAA hourly station reports',
    fields: 'Model, corrected and measured °C at Kodaikanal, Ooty and Coonoor',
    limits: 'One day ahead, repeating the last reading was slightly better.',
    hazards: ['Heat'],
    fixed: { n: 3254, from: '2024-02-01', to: '2025-08-24', file: 'hill-temperature.json' },
  },
];

/** Sources that were looked at and are not in use, with what stands in the way. The registry on the server holds the rest. */
export const PROPOSED: readonly {
  name: string;
  owner: string;
  url: string;
  gives: string;
  found: string;
  needs: string;
}[] = [
  {
    name: 'MET Norway forecast',
    owner: 'Norwegian Meteorological Institute',
    url: 'https://api.met.no',
    gives: 'A second forecast for each place, with its height',
    found: 'It answers. Its terms ask every program to name its owner and a contact.',
    needs: 'A decision of the ResQNet owner on the contact to give.',
  },
  {
    name: 'CHIRPS daily rain, version 3',
    owner: 'Climate Hazards Center, University of California',
    url: 'https://www.chc.ucsb.edu/data/chirps3',
    gives: 'Rain since 1981 on squares of 5 km, for drought',
    found: 'The files can be reached. Each is a large map of the whole world.',
    needs: 'A server with more storage than the free one.',
  },
  {
    name: 'Global Landslide Catalog',
    owner: 'NASA',
    url: 'https://gpm.nasa.gov/landslides',
    gives: 'Past landslides, to test a landslide warning for the hills',
    found: 'The public file address no longer answers (404).',
    needs: 'A working file, or the landslide list of the Geological Survey of India.',
  },
];
