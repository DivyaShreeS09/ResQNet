/** What ResQNet can and cannot do per hazard. `analysis` lists only things that run today on past records. For forecasts see HAZARD_NOW. */
export interface HazardCapability {
  key: string;
  name: string;
  authority: string;
  monitoring: string;
  evidence: string;
  analysis: string[];
  status: 'historical_analysis' | 'reference_only' | 'no_data';
  limits: string;
}
const h = (
  key: string,
  name: string,
  authority: string,
  status: HazardCapability['status'],
  evidence: string,
  analysis: string[],
  monitoring: string,
  limits: string,
): HazardCapability => ({ key, name, authority, monitoring, evidence, analysis, status, limits });
const RELAY = 'Official warnings only; relay is switched off until reuse is permitted.';
/** How each hazard stands today, in the words shown to everybody. */
export const NOW = {
  tested: [
    'Forecast, tested on past days',
    'Did better than simple guesses on 15 past months kept out of the fitting. Not validated: live forecasts have been compared with measurements for a few days only.',
  ],
  early: ['Forecast, experimental', 'Tested on few events. It misses many of them.'],
  untested: ['Forecast, not tested here', 'Taken from a world weather model as it is.'],
  weak: ['Research only', 'No forecast is given to the public. It failed too often in our test.'],
  watched: ['Watched only', 'What has already happened is shown. Nothing is forecast.'],
  rule: [
    'Rain mark only, not a prediction',
    'A fixed rain amount that has never been tested against local events.',
  ],
  none: ['Not known', 'No usable data. Silence here says nothing about safety.'],
} as const;
/** Kept beside the register so that the start page, the outlook and this table cannot disagree. */
export const HAZARD_NOW: Record<string, readonly [keyof typeof NOW, string]> = {
  heatwave: [
    'tested',
    'Highest temperature up to 7 days ahead, within 60 km of 12 weather stations. One day ahead it was usually wrong by 1.2°C, on past days. Only IMD declares a heat wave.',
  ],
  heavy_rain: [
    'early',
    'Chance of 64.5 mm or more up to 5 days ahead, from three weather models. One day ahead, 18 of 27 cases reached 5% or more, with 40 false alarms; 8 reached 20%, with 7 false alarms.',
  ],
  lightning: [
    'early',
    'Chance of thunder near four airports. Better than the season average, but one day ahead not clearly better than the last report. Single strikes cannot be forecast.',
  ],
  forest_fire: [
    'early',
    'Chance for the same day in named forests, only slightly better than counting the fires of yesterday.',
  ],
  cyclone: [
    'untested',
    'Wind from a world model and the international list of active cyclones. Tracks are forecast by IMD only.',
  ],
  river_flood: [
    'weak',
    'No river forecast. A free model showed 16 of 62 real floods in our test, and adding measured rain did not help. Ask the Central Water Commission.',
  ],
  urban_flood: [
    'none',
    'Which street will flood cannot be forecast. Heavy rain is the only early sign shown. Past floods can be studied.',
  ],
  coastal_flood: [
    'untested',
    'Modelled sea level with tides and waves. No tide gauge near Chennai is connected.',
  ],
  storm_surge: ['none', 'No surge forecast and no measured surge heights. Follow INCOIS and IMD.'],
  drought: [
    'watched',
    'Rain of the last 30 days against the same days since 1991. Reservoirs and wells are not covered.',
  ],
  tsunami: [
    'watched',
    'Strong recent earthquakes are listed, not tsunamis. Only INCOIS can warn. Long shaking near the sea: go to high ground.',
  ],
  earthquake: ['watched', 'Listed after they happen. Nobody can predict an earthquake.'],
  wind: [
    'untested',
    'Strongest gust of a world weather model, not checked against local measurements. Follow IMD warnings.',
  ],
  landslide: [
    'rule',
    'For places above 500 m the rain expected in 3 days is shown. It does not predict a landslide: no dated landslide list is held, so nothing could be tested.',
  ],
  urban_fire: ['none', 'Only reports by citizens. No official records are connected.'],
  industrial: ['none', 'Only reports by citizens. No register of dangerous sites is held.'],
  coastal_erosion: [
    'watched',
    'Satellite pictures of any coast on two dates can be compared by eye. No shoreline is measured.',
  ],
  compound: [
    'none',
    'No forecast of events that strike together. The outlook shows each hazard side by side; chains of failures can only be tried as an exercise.',
  ],
};
export const HAZARDS: HazardCapability[] = [
  h(
    'urban_flood',
    'Urban flooding',
    'Greater Chennai Corporation, TNSDMA',
    'historical_analysis',
    'Street-level depth reports or surveyed extents with dates',
    ['Event record for 2015', 'Radar map of open water around Chennai, Oct to Dec 2015'],
    'None connected',
    'Radar misses water between buildings, so the map is weakest exactly where people live.',
  ),
  h(
    'river_flood',
    'River flooding',
    'Central Water Commission, TN Water Resources Dept',
    'historical_analysis',
    'Gauge level with datum and official danger level',
    ['Level change at 4 gauges', 'Reporting gaps', 'Gap reconstruction experiment'],
    'Files re-published periodically; not live',
    'No official danger levels held. One gauge in Chennai.',
  ),
  h(
    'coastal_flood',
    'Coastal flooding',
    'INCOIS',
    'no_data',
    'Tide gauge and wave observations',
    [],
    RELAY,
    'No coastal water-level data held.',
  ),
  h(
    'cyclone',
    'Cyclones',
    'IMD (RSMC New Delhi)',
    'historical_analysis',
    'Best-track positions and intensity',
    ['Tracks near Tamil Nadu since 1842 (NOAA IBTrACS)', 'Event records'],
    RELAY,
    'Early tracks have few positions and often no wind value.',
  ),
  h(
    'wind',
    'Strong winds',
    'IMD',
    'no_data',
    'Measured gusts by place and time',
    [],
    RELAY,
    'No measured wind records held.',
  ),
  h(
    'storm_surge',
    'Storm surges',
    'IMD, INCOIS',
    'no_data',
    'Measured surge heights by place and date',
    [],
    RELAY,
    'No surge measurements held.',
  ),
  h(
    'heavy_rain',
    'Heavy rainfall',
    'IMD',
    'historical_analysis',
    'Rain amount with a stated accumulation period',
    ['Which gauges reported on a date and their largest reading'],
    'Files re-published periodically; not live',
    'Totals are refused: the accumulation period of the readings is unconfirmed.',
  ),
  h(
    'heatwave',
    'Heatwaves',
    'IMD, TN Health Dept',
    'historical_analysis',
    'Station maximum temperature against its normal',
    ['Yearly hottest day and unusually hot days from a NASA model, 5 cities'],
    RELAY,
    'Modelled for a grid about 50 km wide, not thermometer readings. Not the IMD heatwave definition.',
  ),
  h(
    'drought',
    'Drought and water scarcity',
    'TN Revenue Dept, CMWSSB',
    'historical_analysis',
    'Rain deficit, reservoir storage, crop condition',
    ['Reservoir water area by satellite, 2018 and 2019', 'Yearly modelled rain against 1991 to 2020'],
    'None connected',
    'Water area is not stored volume.',
  ),
  h(
    'lightning',
    'Lightning',
    'IMD, IITM',
    'no_data',
    'Strike locations and times',
    [],
    RELAY,
    'No open strike data found.',
  ),
  h(
    'tsunami',
    'Tsunamis',
    'INCOIS (ITEWC)',
    'historical_analysis',
    'Measured run-up heights',
    ['Run-up observations from 1881 and 2004 (NOAA)'],
    RELAY,
    'Observed points only; gaps between them are not safe places.',
  ),
  h(
    'earthquake',
    'Earthquakes',
    'National Centre for Seismology',
    'historical_analysis',
    'Catalogue with time, place, magnitude and depth',
    ['Catalogue map (NCS since 2019, USGS since 1927)'],
    'Catalogue lookup; not live',
    'Small quakes are missing from earlier years, so counts by year are not a trend.',
  ),
  h(
    'landslide',
    'Landslides',
    'Geological Survey of India',
    'no_data',
    'Dated landslide inventory',
    [],
    RELAY,
    'The NASA catalogue server could not be reached; no GSI inventory acquired.',
  ),
  h(
    'forest_fire',
    'Forest fires',
    'Forest Survey of India, TN Forest Dept',
    'historical_analysis',
    'Confirmed fire location and burnt area',
    ['Satellite heat detections in Tamil Nadu, 2019 to 2025 (NASA)'],
    'None connected',
    'A heat detection may be crop burning or industry, not a forest fire.',
  ),
  h(
    'urban_fire',
    'Urban fires',
    'TN Fire and Rescue Services',
    'no_data',
    'Incident records',
    ['Citizen reports only'],
    'Citizen reports',
    'No official incident data.',
  ),
  h(
    'industrial',
    'Industrial and chemical emergencies',
    'TN Directorate of Industrial Safety, TNPCB',
    'no_data',
    'Hazardous-site register and incident records',
    ['Citizen reports only'],
    'Citizen reports',
    'No official site register held.',
  ),
  h(
    'coastal_erosion',
    'Coastal erosion',
    'NCCR, TN Water Resources Dept',
    'no_data',
    'Repeated shoreline surveys',
    [],
    'None',
    'Not analysed yet.',
  ),
  h(
    'compound',
    'Several disasters at once',
    'TNSDMA',
    'no_data',
    'Dated records of linked events and their effects',
    [],
    'None',
    'The links between failures in the exercise are assumed, not measured.',
  ),
];
