/** Kinds of mapped place, with one fixed colour each. Shared by the map and the 3D view. */
export const PLACE_KINDS: Record<string, { label: string; colour: string }> = {
  hospital: { label: 'Hospitals', colour: '#e87ba4' },
  police: { label: 'Police stations', colour: '#6da7ec' },
  fire_station: { label: 'Fire stations', colour: '#eb6834' },
  power_substation: { label: 'Power substations', colour: '#eda100' },
  power_plant: { label: 'Power plants', colour: '#c9a7f5' },
};
export const MAPPED = 'Mapped by OpenStreetMap volunteers. A place may be closed, moved or missing.';
