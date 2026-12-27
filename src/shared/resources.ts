/** What is worth knowing about each kind of resource. `level` is the wording for its supply percentage, null where a percentage makes no sense. */
export const RESOURCE_CLASSES = {
  boat: {
    name: 'Boats',
    level: 'Fuel level',
    crew: true,
    fields: { carries: 'People it carries', motor: 'Motor', jackets: 'Life jackets on board' },
  },
  pump: {
    name: 'Pumps',
    level: 'Fuel level',
    crew: true,
    fields: { flow: 'Litres a minute', power: 'Power source', hose: 'Hose length (m)' },
  },
  vehicle: {
    name: 'Vehicles',
    level: 'Fuel level',
    crew: true,
    fields: {
      carries: 'People it carries',
      load: 'Load (kg)',
      road: 'Water depth it can drive through (cm)',
    },
  },
  people: {
    name: 'Teams',
    level: null,
    crew: true,
    fields: { skills: 'Skills', shift: 'Hours on duty', base: 'Where they start' },
  },
  medical: {
    name: 'Medical supplies',
    level: 'Stock left',
    crew: false,
    fields: { expiry: 'Use before', cold: 'Must be kept cold', store: 'Where it is stored' },
  },
  food: {
    name: 'Food and water',
    level: 'Stock left',
    crew: false,
    fields: { expiry: 'Use before', serves: 'People served for a day', store: 'Where it is stored' },
  },
  other: { name: 'Other', level: 'Supply level', crew: true, fields: { store: 'Where it is stored' } },
} as const;
export type ResourceClass = keyof typeof RESOURCE_CLASSES;
/** Staff type the kind freely, so it is sorted by its words. The first match counts: a pump truck is a pump. */
export const classOf = (kind: string): ResourceClass =>
  /boat|raft|dinghy/i.test(kind)
    ? 'boat'
    : /pump/i.test(kind)
      ? 'pump'
      : /medic(al|ine)|first.?aid|drug|oxygen|blood/i.test(kind) && !/team|staff|crew/i.test(kind)
        ? 'medical'
        : /food|water|ration|meal|milk|rice/i.test(kind) && !/truck|tanker|vehicle/i.test(kind)
          ? 'food'
          : /team|personnel|people|staff|crew|volunteer|diver/i.test(kind)
            ? 'people'
            : /truck|vehicle|ambulance|bus|van|jeep|tanker|tractor|excavator|crane|engine/i.test(kind)
              ? 'vehicle'
              : 'other';
/** Stock can be sent only when nobody has marked it deployed, on the way or under repair. */
export const availableUnits = (r: { status?: string | null; quantity: number; allocated: number }) =>
  (r.status ?? 'available') === 'available' ? Math.max(0, r.quantity - r.allocated) : 0;
export const DETAIL_KEYS = [
  ...new Set(Object.values(RESOURCE_CLASSES).flatMap(c => Object.keys(c.fields))),
] as [string, ...string[]];
