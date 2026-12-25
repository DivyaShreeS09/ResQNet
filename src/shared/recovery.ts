export const RECOVERY_KINDS = ['need', 'repair'] as const;
export const RECOVERY_STATUS = ['open', 'in_progress', 'done'] as const;
export const NEEDS = ['water', 'food', 'shelter', 'medicine', 'clothing', 'sanitation', 'other'] as const;
export const REPAIRS = [
  'power',
  'water_supply',
  'road',
  'bridge',
  'telecom',
  'school',
  'health_centre',
  'housing',
  'drainage',
  'other',
] as const;
export const RECOVERY_NOTICE =
  'These are records written by staff. ResQNet does not measure recovery and orders nothing.';
