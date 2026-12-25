import type { Evidence, Preset } from '../shared/agents.js';

/** Made-up records for practising with the three-agent pipeline. They are returned only in drill mode and are never stored as incidents. */
const inc = (
  n: number,
  title: string,
  hazard: string,
  priority: string,
  hours: number,
  reports: number,
  assigned: boolean,
  lat: number,
  lng: number,
): Evidence => ({
  ref: `INC-${n}`,
  id: null,
  kind: 'incident',
  title: `EXERCISE: ${title}`,
  text: `incident | ${hazard} | priority ${priority} | ${title} | ${reports} citizen reports linked | open ${hours} hours | ${assigned ? 'assigned' : 'nobody assigned'}`,
  hazard,
  priority,
  hours,
  reports,
  assigned,
  lat,
  lng,
});
const stock = (n: number, kind: string, label: string, free: number, unit: string): Evidence => ({
  ref: `STK-${n}`,
  id: null,
  kind: 'stock',
  title: `EXERCISE: ${label}`,
  text: `stock | ${label} | ${free} ${unit} free`,
  stockKind: kind,
  free,
  unit,
});
const centre = (n: number, name: string, free: number | null): Evidence => ({
  ref: `CTR-${n}`,
  id: null,
  kind: 'centre',
  title: `EXERCISE: ${name}`,
  text: `relief centre | ${name} | ${free === null ? 'free places not reported' : `${free} places free`}`,
  free,
});
const STOCK = [
    stock(1, 'boat', 'inflatable boats', 6, 'boats'),
    stock(2, 'pump', 'diesel pumps', 4, 'pumps'),
    stock(3, 'food', 'food packets', 500, 'packets'),
  ],
  CENTRES = [centre(1, 'community hall', 120), centre(2, 'school block', null)];
export const DRILLS: Record<Preset, Evidence[]> = {
  normal: [
    inc(1, 'blocked roadside drain', 'waterlogging', 'low', 3, 1, true, 12.9785, 80.2205),
    ...STOCK,
    ...CENTRES,
  ],
  moderate: [
    inc(1, 'water across Taramani Link Road', 'waterlogging', 'medium', 2, 2, true, 12.9863, 80.2432),
    inc(2, 'subway filling at Guindy', 'flood', 'high', 1, 2, false, 13.0067, 80.2117),
    ...STOCK,
    ...CENTRES,
  ],
  flood: [
    inc(
      1,
      'families on upper floors near Vijaya Nagar',
      'trapped_persons',
      'critical',
      2,
      4,
      false,
      12.9785,
      80.2205,
    ),
    inc(2, 'subway under water at Guindy', 'flood', 'high', 3, 2, true, 13.0067, 80.2117),
    inc(3, 'river over the bank at Kotturpuram', 'flood', 'critical', 1, 3, true, 13.0231, 80.2411),
    {
      ref: 'REP-1',
      id: null,
      kind: 'report',
      title: 'EXERCISE: dialysis patient cannot be moved',
      text: 'unread citizen report | medical_emergency | reported severity critical | dialysis patient cannot be moved',
      hazard: 'medical_emergency',
      priority: 'critical',
      lat: 12.982,
      lng: 80.223,
      hours: 1,
    },
    ...STOCK,
    ...CENTRES,
  ],
};
