/** Heat index in °C from air temperature and humidity: the US National Weather Service regression (Rothfusz, 1990) with its published adjustments. */
export function heatIndexC(tC: number, rh: number): number {
  const T = (tC * 9) / 5 + 32,
    simple = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
  let h = (simple + T) / 2;
  if (h >= 80) {
    h =
      -42.379 +
      2.04901523 * T +
      10.14333127 * rh -
      0.22475541 * T * rh -
      0.00683783 * T * T -
      0.05481717 * rh * rh +
      0.00122874 * T * T * rh +
      0.00085282 * T * rh * rh -
      0.00000199 * T * T * rh * rh;
    if (rh < 13 && T >= 80 && T <= 112) h -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    else if (rh > 85 && T >= 80 && T <= 87) h += ((rh - 85) / 10) * ((87 - T) / 5);
  }
  return Math.round(((h - 32) * 50) / 9) / 10;
}
export type HeatBand = 'none' | 'caution' | 'extreme_caution' | 'danger' | 'extreme_danger';
/** Bands published by the US National Weather Service. They are not IMD heat-wave criteria. */
export const heatBand = (h: number): HeatBand =>
  h >= 51.7
    ? 'extreme_danger'
    : h >= 39.4
      ? 'danger'
      : h >= 32.2
        ? 'extreme_caution'
        : h >= 26.7
          ? 'caution'
          : 'none';
/** Share of past values that lie below `x`, 0 to 100. Ties count half. */
export const percentileOf = (x: number, past: number[]) =>
  past.length
    ? Math.round(
        (100 * (past.filter(p => p < x).length + past.filter(p => p === x).length / 2)) / past.length,
      )
    : null;
