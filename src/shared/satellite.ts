/** Daily picture layers served by NASA GIBS. `zoom` is the finest zoom the source holds. */
export const DAILY = {
  truecolour: {
    id: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
    ext: 'jpg',
    set: 'GoogleMapsCompatible_Level9',
    zoom: 9,
    name: 'True colour (NOAA-20 VIIRS)',
    satellite: 'NOAA-20',
    instrument: 'VIIRS',
    metres: 375,
    from: '2018-01-05',
    lagDays: 1,
    group: 'picture',
  },
  truecolour_modis: {
    id: 'MODIS_Terra_CorrectedReflectance_TrueColor',
    ext: 'jpg',
    set: 'GoogleMapsCompatible_Level9',
    zoom: 9,
    name: 'True colour (Terra MODIS, from 2000)',
    satellite: 'Terra',
    instrument: 'MODIS',
    metres: 250,
    from: '2000-02-24',
    lagDays: 25,
    group: 'picture',
  },
  rain: {
    id: 'IMERG_Precipitation_Rate',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level6',
    zoom: 6,
    name: 'Rain rate (GPM IMERG)',
    satellite: 'GPM and partners',
    instrument: 'microwave and infrared, merged',
    metres: 10000,
    from: '2000-06-01',
    lagDays: 2,
    group: 'overlay',
  },
  flood: {
    id: 'VIIRS_Combined_Flood_2-Day',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level9',
    zoom: 9,
    name: 'Unusual water, 2 days (VIIRS)',
    satellite: 'Suomi NPP and NOAA-20',
    instrument: 'VIIRS',
    metres: 375,
    from: '2024-06-01',
    lagDays: 1,
    group: 'overlay',
  },
  radarwater: {
    id: 'OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level12',
    zoom: 12,
    name: 'Water seen by radar (Sentinel-1, OPERA)',
    satellite: 'Sentinel-1',
    instrument: 'C-band radar',
    metres: 30,
    from: '2024-09-01',
    lagDays: 1,
    group: 'overlay',
  },
  greenness: {
    id: 'VIIRS_NOAA20_NDVI_8Day',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level8',
    zoom: 8,
    name: 'Plant greenness, 8 days (NDVI)',
    satellite: 'NOAA-20',
    instrument: 'VIIRS',
    metres: 500,
    from: '2018-01-05',
    lagDays: 3,
    group: 'overlay',
  },
  landheat: {
    id: 'VIIRS_NOAA20_Land_Surface_Temp_Day',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level7',
    zoom: 7,
    name: 'Heat of the ground by day',
    satellite: 'NOAA-20',
    instrument: 'VIIRS',
    metres: 1000,
    from: '2020-01-01',
    lagDays: 1,
    group: 'overlay',
  },
  soil: {
    id: 'SMAP_L4_Analyzed_Surface_Soil_Moisture',
    ext: 'png',
    set: 'GoogleMapsCompatible_Level6',
    zoom: 6,
    name: 'Soil wetness (SMAP, model with satellite)',
    satellite: 'SMAP',
    instrument: 'L-band radiometer and model',
    metres: 9000,
    from: '2015-03-31',
    lagDays: 4,
    group: 'overlay',
  },
} as const;
export type DailyKey = keyof typeof DAILY;
export const VIEWS = {
  truecolour: {
    name: 'True colour',
    needs: ['red', 'green', 'blue'],
    says: 'Red, green and blue light, about as the eye would see it.',
  },
  ndvi: {
    name: 'Plant cover (NDVI)',
    needs: ['nir', 'red'],
    says: '(near infrared − red) ÷ (near infrared + red). Healthy plants are high; water is below zero.',
  },
  ndwi: {
    name: 'Open water (NDWI)',
    needs: ['green', 'nir'],
    says: '(green − near infrared) ÷ (green + near infrared), McFeeters 1996. Above zero is usually water. Bright roofs can also be above zero.',
  },
  mndwi: {
    name: 'Open water in towns (MNDWI)',
    needs: ['green', 'swir16'],
    says: '(green − short-wave infrared) ÷ (green + short-wave infrared), Xu 2006. It separates water from buildings better than NDWI.',
  },
} as const;
export type ViewKey = keyof typeof VIEWS;
export interface Scene {
  id: string;
  at: string;
  cloudPct: number;
  satellite: string;
  tile: string;
}
export interface SceneView {
  scene: Scene;
  view: ViewKey;
  image: string;
  bounds: [[number, number], [number, number]];
  metres: number;
  clearPct: number;
  stats: { mean: number | null; waterKm2: number | null; areaKm2: number };
}
export interface SceneChange {
  before: Scene;
  after: Scene;
  image: string;
  bounds: [[number, number], [number, number]];
  metres: number;
  comparedPct: number;
  comparedKm2: number;
  newWaterKm2: number;
  lostWaterKm2: number;
  sameWaterKm2: number;
}
