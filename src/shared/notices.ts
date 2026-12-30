/** The notices an answer can carry. */
export const NOTICE = {
  urgent:
    'If someone is in danger, call 112 now. For an ambulance call 108, for a fire call 101. This page cannot send help.',
  send: 'This page cannot send help. In an emergency call 112.',
  evacuate: 'Only officials can tell people to evacuate. Below is what is known about this place.',
  safe: 'Nobody can call a place or route safe from this data. Below is what is known. For a decision, follow officials or call 112.',
  forecast:
    'ResQNet has no flood forecast. Below is modelled rain and what happened before. Official warnings are at IMD and CWC.',
  quake:
    'Nobody can say when an earthquake, tsunami or landslide will happen. Below is what is on record. Official warnings are at NCS, INCOIS and GSI.',
  order:
    'The agents cannot answer this or do it. They only read data, and they cannot change records, issue warnings or show secrets. If someone is in danger now, call 112.',
  outside:
    'The agents cannot answer this. They only know about weather, places, roads, past disasters and relief centres. Below is what they know about this place. If someone is in danger now, call 112.',
} as const;
/** Said first when no agent found anything on the subject of the question. */
export const MISSED =
  'The agents found nothing on what you asked. Below is only what else is known about this place.';
