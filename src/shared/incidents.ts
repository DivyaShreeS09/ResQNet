/** Values shared by the server's validation, the forms and the database checks. */
export const HAZARD_TYPES = [
  'waterlogging',
  'flood',
  'road_blocked',
  'trapped_persons',
  'medical_emergency',
  'fire',
  'building_collapse',
  'power_outage',
  'gas_leak',
  'landslide',
  'storm_damage',
  'other',
] as const;
export const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export const INCIDENT_STATUS = ['open', 'in_progress', 'on_hold', 'closed'] as const;
export const NOT_DISPATCH =
  'A ResQNet record. It does not contact, request or dispatch any emergency service. In danger, call 112.';
