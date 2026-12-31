/** Rules that decide whether weather from somewhere else may speak for a chosen place. */

/** Air cools by about 6.5 °C for each kilometre of height (standard atmosphere). Tested at three hill stations: docs/evaluation/hill-temperature.json. */
export const LAPSE_C_PER_M = 0.0065;
/** Above this difference between the model's ground and the real ground, the correction is mentioned to the reader. */
export const HEIGHT_NOTE_M = 300;
export const atHeight = (c: number, modelM: number, groundM: number) =>
  Math.round((c - LAPSE_C_PER_M * (groundM - modelM)) * 10) / 10;

export interface LocalDay {
  day: string;
  rainMm: number;
  /** Null when the height of the place is not known, because the value could be wrong by many degrees. */
  maxC: number | null;
}
export interface LocalForecast {
  runOn: string;
  groundM: number | null;
  modelM: number;
  corrected: boolean;
  days: LocalDay[];
}
export interface Observed {
  station: string;
  at: string;
  km: number;
  tempC: number;
  windKmh: number | null;
  /** Present weather in the words of the report: rain, mist, thunder. Null when nothing was reported. */
  sky: 'thunder' | 'rain' | 'mist' | 'haze' | null;
}
/**
 * NASA joins two models in its soil series: the settled one, and a quick one for the newest weeks. The values jump where they meet
 * (Chennai, 1 December 2026: 0.84 to 0.62 in a day), so only the settled part may be compared with earlier years.
 */
export const settledUntil = (today: string) => {
  const d = new Date(`${today}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCDate() >= 28 ? 0 : 1), 0))
    .toISOString()
    .slice(0, 10);
};
export interface Soil {
  to: string;
  wetness: number;
  percentile: number;
  years: number;
  past: { year: number; v: number }[];
}
/** Airports that report every half hour. Names are towns, so that a reader knows them. */
export const AIRPORTS: Record<string, string> = {
  VOMM: 'Chennai',
  VOMD: 'Madurai',
  VOCB: 'Coimbatore',
  VOTR: 'Tiruchirappalli',
  VOTV: 'Thiruvananthapuram',
  VOBG: 'Bengaluru',
};
/** A reading speaks for places close by and at a similar height only. */
export const speaksFor = (km: number, stationM: number, groundM: number | null) =>
  km <= 30 && (groundM === null ? km <= 15 : Math.abs(stationM - groundM) <= 150);
