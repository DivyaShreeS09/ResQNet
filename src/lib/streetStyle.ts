import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { NEARBY } from '../shared/places';

/** Street map in the colours of the approved ResQNet maps. The same names, widths and order are used in both looks. */
const INK = {
  light: {
    land: '#eef3ec',
    town: '#e6ebe4',
    green: '#cfe3c6',
    park: '#c2dfb8',
    sand: '#efe6cf',
    water: '#9fd0e8',
    river: '#3b93c4',
    major: '#c99a45',
    casing: '#ffffff',
    minor: '#ffffff',
    minorEdge: '#c3cfd6',
    path: '#b6a88a',
    rail: '#7a8896',
    build: '#d5dcdf',
    buildEdge: '#b3bfc6',
    text: '#22384d',
    soft: '#4a6176',
    halo: '#f7faf6',
    waterText: '#1c6b96',
    border: '#8ba0b3',
    institution: '#dfe3ee',
  },
  dark: {
    land: '#0f2233',
    town: '#122739',
    green: '#12302f',
    park: '#153a31',
    sand: '#24303a',
    water: '#124766',
    river: '#1f8fb8',
    major: '#a8823f',
    casing: '#0a1826',
    minor: '#2f4a62',
    minorEdge: '#0c1c2b',
    path: '#4a5b52',
    rail: '#5d7185',
    build: '#1b3549',
    buildEdge: '#2f506b',
    text: '#dfe9f2',
    soft: '#a9bfd3',
    halo: '#081522',
    waterText: '#6cc7ea',
    border: '#4a6b88',
    institution: '#1a2e4a',
  },
} as const;
const CLASS: Record<string, keyof typeof NEARBY> = {
  hospital: 'hospital',
  clinic: 'clinic',
  doctors: 'clinic',
  dentist: 'clinic',
  pharmacy: 'pharmacy',
  chemist: 'pharmacy',
  police: 'police',
  fire_station: 'fire_station',
  fuel: 'fuel',
  school: 'school',
  kindergarten: 'school',
  college: 'college',
  university: 'college',
  bank: 'bank',
  atm: 'bank',
  bus: 'bus',
  railway: 'rail',
  park: 'park',
  garden: 'park',
  place_of_worship: 'worship',
  restaurant: 'food',
  cafe: 'food',
  fast_food: 'food',
  bakery: 'food',
  town_hall: 'community',
  library: 'community',
  shop: 'shop',
  grocery: 'shop',
  clothing_store: 'shop',
  alcohol_shop: 'shop',
};
const VITAL = ['hospital', 'pharmacy', 'police', 'fire_station', 'fuel', 'railway'];
export interface Photo {
  url: string;
  bounds: [[number, number], [number, number]];
}
const corners = ([[s, w], [n, e]]: Photo['bounds']): [
  [number, number],
  [number, number],
  [number, number],
  [number, number],
] => [
  [w, n],
  [e, n],
  [e, s],
  [w, s],
];

export function streetStyle(o: {
  dark: boolean;
  lang: 'en' | 'ta';
  origin: string;
  photo: { wide: Photo; detail: Photo | null } | null; // the sharp one is 1.6 MB, so it is null until somebody zooms in
  plain?: boolean;
  solid?: boolean;
}): StyleSpecification {
  const c = INK[o.dark ? 'dark' : 'light'],
    P = Boolean(o.photo),
    halo = P ? '#06121d' : c.halo,
    text = P ? '#f2f7fb' : c.text,
    soft = P ? '#cfdeea' : c.soft;
  const get = (k: string): ExpressionSpecification => ['get', k],
    z = (...s: (number | ExpressionSpecification)[]): ExpressionSpecification =>
      ['interpolate', ['exponential', 1.5], ['zoom'], ...s] as unknown as ExpressionSpecification;
  const en: ExpressionSpecification = ['coalesce', get('name:en'), get('name:latin'), get('name')],
    ta: ExpressionSpecification = ['coalesce', get('name:ta'), get('name')];
  const one: ExpressionSpecification = o.lang === 'ta' ? ta : en; // places show the second language under the first
  const two: ExpressionSpecification = [
    'case',
    ['all', ['has', 'name:ta'], ['!=', get('name:ta'), en]],
    [
      'format',
      o.lang === 'ta' ? get('name:ta') : en,
      {},
      '\n',
      {},
      o.lang === 'ta' ? en : get('name:ta'),
      { 'font-scale': 0.82 },
    ],
    one,
  ];
  const is = (...v: string[]): ExpressionSpecification => ['match', get('class'), v, true, false],
    fit = P ? 0.75 : 1;
  const road = (
    id: string,
    cls: string[],
    width: (number | ExpressionSpecification)[],
    colour: string,
    min: number,
  ): LayerSpecification[] => [
    {
      id: `${id}-edge`,
      type: 'line',
      source: 's',
      'source-layer': 'transportation',
      minzoom: Math.max(min, 11),
      filter: ['all', is(...cls), ['!=', get('brunnel'), 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': P ? '#06121d' : cls[0] === 'minor' ? c.minorEdge : c.casing,
        'line-width': z(...width.map((w, i) => (i % 2 ? (w as number) + 1.6 : w))),
        'line-opacity': P ? 0.55 : 1,
      },
    },
    {
      id,
      type: 'line',
      source: 's',
      'source-layer': 'transportation',
      minzoom: min,
      filter: is(...cls),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': colour,
        'line-width': z(...width),
        'line-opacity': ['match', get('brunnel'), 'tunnel', 0.35, fit],
      },
    },
  ];
  const kind: ExpressionSpecification = [
    'match',
    get('class'),
    ...Object.entries(CLASS).flatMap(([k, v]) => [k, NEARBY[v].colour]),
    '#8a97a5',
  ] as unknown as ExpressionSpecification;
  const poi = (id: string, min: number, filter: ExpressionSpecification): LayerSpecification[] => [
    {
      id: `${id}-dot`,
      type: 'circle',
      source: 's',
      'source-layer': 'poi',
      minzoom: min,
      filter,
      paint: {
        'circle-radius': z(13, 2.6, 17, 5.5),
        'circle-color': kind,
        'circle-stroke-color': halo,
        'circle-stroke-width': 1.2,
      },
    },
    {
      id: `${id}-name`,
      type: 'symbol',
      source: 's',
      'source-layer': 'poi',
      minzoom: min + 0.6,
      filter: ['all', filter, ['has', 'name']],
      layout: {
        'text-field': one,
        'text-font': ['ui'],
        'text-size': z(14, 10, 18, 12.5),
        'text-anchor': 'top',
        'text-offset': [0, 0.6],
        'text-max-width': 8,
        'text-optional': true,
        'symbol-sort-key': ['coalesce', get('rank'), 99],
        'text-padding': 3,
      },
      paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.4 },
    },
  ];
  const layers: LayerSpecification[] = [
    { id: 'ground', type: 'background', paint: { 'background-color': c.land } },
    {
      id: 'cover',
      type: 'fill',
      source: 's',
      'source-layer': 'landcover',
      paint: {
        'fill-color': [
          'match',
          get('class'),
          'sand',
          c.sand,
          ['wood', 'grass', 'wetland', 'farmland'],
          c.green,
          c.land,
        ],
        'fill-opacity': 0.6,
      },
    },
    {
      id: 'use',
      type: 'fill',
      source: 's',
      'source-layer': 'landuse',
      paint: {
        'fill-color': [
          'match',
          get('class'),
          ['hospital', 'school', 'university', 'college', 'kindergarten', 'library'],
          c.institution,
          ['cemetery', 'pitch', 'playground', 'stadium', 'track'],
          c.park,
          ['beach'],
          c.sand,
          c.town,
        ],
      },
    },
    {
      id: 'park',
      type: 'fill',
      source: 's',
      'source-layer': 'park',
      paint: { 'fill-color': c.park, 'fill-opacity': 0.55 },
    },
    { id: 'water', type: 'fill', source: 's', 'source-layer': 'water', paint: { 'fill-color': c.water } },
    {
      id: 'stream',
      type: 'line',
      source: 's',
      'source-layer': 'waterway',
      paint: { 'line-color': c.river, 'line-width': z(8, 0.6, 14, 2.2, 18, 7) },
    },
  ];
  if (o.photo) {
    const look = {
      'raster-brightness-max': o.dark ? 0.66 : 1,
      'raster-saturation': o.dark ? -0.1 : 0.1,
      'raster-contrast': o.dark ? 0.12 : 0,
      'raster-fade-duration': 0,
    };
    layers.push({
      id: 'photo',
      type: 'raster',
      source: 'wide',
      paint: { ...look, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 1, 16.5, 0.35] },
    });
    if (o.photo.detail)
      layers.push({
        id: 'photo-near',
        type: 'raster',
        source: 'detail',
        minzoom: 12.5,
        paint: { ...look, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 1, 16.5, 0.35] },
      });
  }
  layers.push(
    {
      id: 'building',
      type: 'fill',
      source: 's',
      'source-layer': 'building',
      minzoom: 13.5,
      paint: {
        'fill-color': P ? (o.dark ? '#27465f' : '#f3f0e6') : c.build,
        'fill-outline-color': P ? '#5f86a5' : c.buildEdge,
        'fill-opacity': P ? ['interpolate', ['linear'], ['zoom'], 14, 0.15, 16.5, 0.8] : 1,
      },
    },
    {
      id: 'aeroway',
      type: 'line',
      source: 's',
      'source-layer': 'aeroway',
      minzoom: 11,
      paint: { 'line-color': c.rail, 'line-width': z(11, 1, 16, 18), 'line-opacity': 0.5 },
    },
    ...road('path', ['path', 'track'], [14, 0.6, 18, 3], c.path, 14.5),
    ...road('minor', ['minor', 'service'], [12.5, 0.5, 15, 2, 18, 11], P ? '#c9d3dc' : c.minor, 12.5),
    ...road('tertiary', ['tertiary'], [10, 0.5, 14, 2.4, 18, 15], P ? '#e9cf9a' : c.minor, 10),
    ...road('main', ['secondary', 'primary'], [8, 0.6, 13, 2.4, 18, 19], P ? '#f0b95a' : c.major, 8),
    ...road('trunk', ['trunk', 'motorway'], [5, 0.7, 12, 3, 18, 22], P ? '#ffb64a' : c.major, 5),
    {
      id: 'rail',
      type: 'line',
      source: 's',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: is('rail', 'transit'),
      paint: {
        'line-color': P ? '#dbe4ec' : c.rail,
        'line-width': z(9, 0.6, 14, 1.6, 18, 4),
        'line-dasharray': [4, 2],
      },
    },
    {
      id: 'district',
      type: 'line',
      source: 's',
      'source-layer': 'boundary',
      filter: ['all', ['<=', get('admin_level'), 4], ['!=', get('maritime'), 1]],
      paint: { 'line-color': c.border, 'line-width': 1, 'line-dasharray': [4, 3] },
    },
  );
  if (o.solid)
    layers.push({
      id: 'solid',
      type: 'fill-extrusion',
      source: 's',
      'source-layer': 'building',
      minzoom: 13.5,
      paint: {
        'fill-extrusion-color': [
          'interpolate',
          ['linear'],
          ['coalesce', get('render_height'), 5],
          0,
          o.dark ? '#27465f' : '#dfe3e6',
          30,
          o.dark ? '#3d7ba3' : '#b9cfe0',
          100,
          o.dark ? '#7cc4e8' : '#6fa6cc',
        ],
        'fill-extrusion-height': ['coalesce', get('render_height'), 5],
        'fill-extrusion-base': ['coalesce', get('render_min_height'), 0],
        'fill-extrusion-opacity': 0.88,
      },
    });
  if (!o.plain)
    layers.push(
      {
        id: 'number',
        type: 'symbol',
        source: 's',
        'source-layer': 'housenumber',
        minzoom: 17,
        layout: { 'text-field': get('housenumber'), 'text-font': ['ui'], 'text-size': 10 },
        paint: { 'text-color': soft, 'text-halo-color': halo, 'text-halo-width': 1 },
      },
      {
        id: 'water-name',
        type: 'symbol',
        source: 's',
        'source-layer': 'water_name',
        layout: {
          'text-field': one,
          'text-font': ['ui'],
          'text-size': 12,
          'text-max-width': 6,
          'symbol-placement': 'point',
        },
        paint: { 'text-color': P ? '#a9e2fa' : c.waterText, 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
      {
        id: 'stream-name',
        type: 'symbol',
        source: 's',
        'source-layer': 'waterway',
        minzoom: 11,
        filter: ['has', 'name'],
        layout: {
          'symbol-placement': 'line',
          'text-field': one,
          'text-font': ['ui'],
          'text-size': 11.5,
          'symbol-spacing': 320,
        },
        paint: { 'text-color': P ? '#a9e2fa' : c.waterText, 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
      {
        id: 'street-name',
        type: 'symbol',
        source: 's',
        'source-layer': 'transportation_name',
        minzoom: 11.5,
        layout: {
          'symbol-placement': 'line',
          'text-field': one,
          'text-font': ['ui'],
          'text-size': z(12, 10, 17, 13),
          'symbol-spacing': 280,
          'text-max-angle': 35,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.6 },
      },
      ...poi('vital', 13, is(...VITAL)),
      ...poi('poi', 15, [
        'all',
        ['!', is(...VITAL)],
        ['any', ['<', get('rank'), 20], ['>=', ['zoom'], 16.5]],
      ]),
      {
        id: 'place-small',
        type: 'symbol',
        source: 's',
        'source-layer': 'place',
        minzoom: 11,
        filter: is('suburb', 'quarter', 'neighbourhood', 'village', 'hamlet'),
        layout: {
          'text-field': two,
          'text-font': ['ui'],
          'text-size': z(11, 10.5, 16, 15),
          'text-max-width': 8,
          'symbol-sort-key': ['coalesce', get('rank'), 50],
          'text-padding': 6,
        },
        paint: { 'text-color': soft, 'text-halo-color': halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'place-town',
        type: 'symbol',
        source: 's',
        'source-layer': 'place',
        minzoom: 6,
        maxzoom: 15,
        filter: is('city', 'town'),
        layout: {
          'text-field': two,
          'text-font': ['ui'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            ['match', get('class'), 'city', 12, 9.5],
            13,
            ['match', get('class'), 'city', 21, 15],
          ],
          'text-max-width': 8,
          'symbol-sort-key': ['coalesce', get('rank'), 50],
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.8 },
      },
    );
  return {
    version: 8,
    sources: {
      s: { type: 'vector', tiles: [`${o.origin}/api/basemap/tiles/{z}/{x}/{y}`], minzoom: 0, maxzoom: 14 },
      ...(o.photo
        ? {
            wide: { type: 'image', url: o.photo.wide.url, coordinates: corners(o.photo.wide.bounds) },
            ...(o.photo.detail && {
              detail: { type: 'image', url: o.photo.detail.url, coordinates: corners(o.photo.detail.bounds) },
            }),
          }
        : {}),
    } as StyleSpecification['sources'],
    layers,
  };
}
