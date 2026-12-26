import { z } from 'zod';

/** Shelters, rescue and supplies under stated assumptions. Counting only: no people, damage or casualties are predicted. */
export const responseSchema = z
  .object({
    people: z.number().int().min(100).max(1_000_000),
    needPct: z.number().min(0).max(100),
    assistedPct: z.number().min(0).max(100),
    shelters: z.number().int().min(0).max(2000),
    placesEach: z.number().int().min(10).max(5000),
    lostPct: z.number().min(0).max(100),
    lostAtH: z.number().min(0).max(72),
    boats: z.number().int().min(0).max(1000),
    perTrip: z.number().int().min(1).max(60),
    tripMin: z.number().min(10).max(360),
    delayH: z.number().min(0).max(24),
    roadsShutPct: z.number().min(0).max(90),
    haltFromH: z.number().min(0).max(72),
    haltHours: z.number().min(0).max(48),
    hours: z.number().int().min(6).max(72),
    waterStockL: z.number().min(0).max(50_000_000),
  })
  .strict();
export type ResponseInput = z.infer<typeof responseSchema>;
export const RESPONSE_START: ResponseInput = {
  people: 20000,
  needPct: 40,
  assistedPct: 25,
  shelters: 12,
  placesEach: 500,
  lostPct: 0,
  lostAtH: 6,
  boats: 20,
  perTrip: 8,
  tripMin: 60,
  delayH: 3,
  roadsShutPct: 30,
  haltFromH: 0,
  haltHours: 0,
  hours: 48,
  waterStockL: 60000,
};
export const PER_PERSON = { waterL: 15, areaM2: 3.5, toiletPeople: 20, kcal: 2100 } as const;
export const RESPONSE_ASSUMPTIONS = [
  'The number of people is your assumption. ResQNet holds no population count for a flooded area.',
  'People who can move on their own are assumed to set out evenly over six hours, and later when roads are shut.',
  'Each boat or vehicle is assumed to repeat the same trip without a break. Shut roads make each trip longer in proportion.',
  'Needs per person follow the Sphere Handbook 2018: 15 litres of water a day, 3.5 m² of covered space, one toilet for 20 people and 2,100 kcal a day.',
  'The second hazard stops all boats and vehicles for the hours you choose.',
] as const;
interface ResponseStep {
  h: number;
  sheltered: number;
  waiting: number;
  noPlace: number;
  places: number;
  waterL: number;
}
export interface ResponseResult {
  need: number;
  /** Of `need`: carried by boats and vehicles, and those who make their own way. */
  assisted: number;
  own: number;
  /** The hour after which the last person who needs transport has been carried. */
  assistedDoneAtH: number | null;
  steps: ResponseStep[];
  allMovedAtH: number | null;
  peakWaiting: number;
  peakNoPlace: number;
  capacity: number;
  capacityAfter: number;
  tripsPerHour: number;
  movedPerHour: number;
  waterPerDayL: number;
  waterRunsOutH: number | null;
  toilets: number;
  areaM2: number;
  kcalPerDay: number;
  moreBoats: number;
  moreShelters: number;
}
export function runResponse(s: ResponseInput): ResponseResult {
  const need = Math.round((s.people * s.needPct) / 100),
    assisted = Math.round((need * s.assistedPct) / 100),
    own = need - assisted,
    slow = 1 / (1 - s.roadsShutPct / 100),
    ownHours = 6 * slow,
    rate = (s.boats * s.perTrip * 60) / (s.tripMin * slow),
    cap = s.shelters * s.placesEach,
    after = Math.round(cap * (1 - s.lostPct / 100));
  const halted = (h: number) => h >= s.haltFromH && h < s.haltFromH + s.haltHours;
  let left = assisted,
    ownLeft = own,
    moved = 0,
    water = 0,
    out: number | null = null,
    carried: number | null = assisted ? null : 0;
  const steps: ResponseStep[] = [{ h: 0, sheltered: 0, waiting: need, noPlace: 0, places: cap, waterL: 0 }];
  for (let h = 1; h <= s.hours; h++) {
    const open = !halted(h - 1),
      a = open && h > s.delayH ? Math.min(left, rate * Math.min(1, h - s.delayH)) : 0,
      b = open ? Math.min(ownLeft, own / ownHours) : 0;
    left -= a;
    ownLeft -= b;
    moved += a + b;
    if (carried === null && left < 0.5) carried = h;
    const places = h > s.lostAtH ? after : cap,
      sheltered = Math.min(moved, places);
    water += (sheltered * PER_PERSON.waterL) / 24;
    if (out === null && water > s.waterStockL) out = h;
    steps.push({
      h,
      sheltered: Math.round(sheltered),
      waiting: Math.round(left + ownLeft),
      noPlace: Math.round(moved - sheltered),
      places,
      waterL: Math.round(water),
    });
  }
  const all = steps.find(x => x.waiting === 0)?.h ?? null,
    peakNoPlace = Math.max(...steps.map(x => x.noPlace)),
    end = Math.min(...[need, after]),
    day = 24,
    hrs = Math.max(1, day - s.delayH - (s.haltFromH < day ? Math.min(s.haltHours, day - s.haltFromH) : 0)),
    perBoat = (s.perTrip * 60) / (s.tripMin * slow);
  return {
    need,
    assisted,
    own,
    assistedDoneAtH: carried,
    steps,
    allMovedAtH: all,
    peakWaiting: steps[Math.min(steps.length - 1, Math.ceil(s.delayH))].waiting,
    peakNoPlace,
    capacity: cap,
    capacityAfter: after,
    tripsPerHour: Math.round((10 * s.boats * 60) / (s.tripMin * slow)) / 10,
    movedPerHour: Math.round(rate),
    waterPerDayL: end * PER_PERSON.waterL,
    waterRunsOutH: out,
    toilets: Math.ceil(end / PER_PERSON.toiletPeople),
    areaM2: Math.round(end * PER_PERSON.areaM2),
    kcalPerDay: end * PER_PERSON.kcal,
    moreBoats: Math.max(0, Math.ceil(assisted / (perBoat * hrs)) - s.boats),
    moreShelters: Math.max(0, Math.ceil((need - after) / s.placesEach)),
  };
}
