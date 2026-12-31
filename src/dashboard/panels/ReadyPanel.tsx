import { useState } from 'react';
import { ClipboardCheck, LifeBuoy, MapPin, Megaphone, Phone, Printer } from 'lucide-react';
import { t } from '../../lib/i18n';
import { go } from '../../lib/router';
import { useGet } from '../../lib/useApi';
import { outlook, type PlaceForecast } from '../../shared/outlook';
import { PlaceBar, placeName, usePlace } from '../../components/Place';
import { Nearby } from '../../components/PlaceFinder';
import { OfficialLinks, type OpenReply } from '../../components/OpenSource';
import { btn, Head } from '../../components/ui';

const CALL: [string, string][] = [
  ['112', 'Any emergency'],
  ['108', 'Ambulance'],
  ['101', 'Fire and rescue'],
  ['1077', 'District disaster helpline'],
  ['14416', 'Mental health helpline, free, day and night'],
  ['100', 'Police'],
  ['1070', 'State disaster helpline'],
  ['181', 'Women in distress'],
  ['1098', 'Children in distress'],
  ['104', 'Health advice'],
  ['94987 94987', 'Electricity complaints'],
];
const GUIDE: Record<string, [string, string[]]> = {
  flood: [
    'Flood and heavy rain',
    [
      'Move to a higher floor or higher ground before water reaches your door.',
      'Switch off electricity at the main switch if water may enter.',
      'Do not walk or drive through moving water. Water at knee height can knock you over.',
      'Keep away from open drains, canals and fallen wires.',
      'Drink only boiled or bottled water afterwards.',
    ],
  ],
  cyclone: [
    'Cyclone',
    [
      'Stay indoors, away from windows, until officials say the storm has passed.',
      'A sudden calm can be the centre of the storm. The wind comes back from the other side.',
      'Tie down or bring in loose things. Trim weak branches early.',
      'Fishers should not go to sea when IMD warns against it.',
      'Charge phones and fill water before the wind rises.',
    ],
  ],
  heat: [
    'Heatwave',
    [
      'Drink water often, even when not thirsty.',
      'Stay out of the sun between 12 and 3 in the afternoon.',
      'Hot dry skin, confusion or fainting can be heat stroke. Call 108 and cool the person.',
      'Never leave children or animals in a parked vehicle.',
    ],
  ],
  quake: [
    'Earthquake and tsunami',
    [
      'Drop, cover and hold on. Do not run outside while the ground shakes.',
      'On the coast, go inland or uphill at once after strong shaking or if the sea draws back.',
      'Stay away from the beach until officials say it is over. Later waves can be larger.',
    ],
  ],
  slide: [
    'Landslide',
    [
      'On a steep slope, leave early when rain is long and heavy. Do not wait for night.',
      'Watch for new cracks, leaning trees or poles, and muddy water where it was clear.',
      'Go sideways out of the path of a slide, not down the slope.',
      'Stay away afterwards. A second slide is common.',
    ],
  ],
  power: [
    'Power cut and gas leak',
    [
      'If you smell gas, open windows, do not touch switches and go outside.',
      'Never run a generator indoors.',
      'Keep the refrigerator closed.',
    ],
  ],
};
const KIT: [string, string[]][] = [
  [
    'Water and food',
    [
      'Drinking water, 4 litres a person each day, for 3 days',
      'Dry food that needs no cooking',
      'Baby food or special food',
    ],
  ],
  [
    'Health',
    [
      'First aid kit',
      'Regular medicines for a week and prescriptions',
      'Soap, sanitary pads, masks',
      'Water purification tablets',
    ],
  ],
  [
    'Papers and money',
    [
      'Aadhaar, ration card and insurance papers in a waterproof bag',
      'Cash in small notes',
      'Written list of phone numbers',
    ],
  ],
  [
    'Tools',
    [
      'Torch and spare batteries',
      'Charged power bank',
      'Battery or wind-up radio',
      'Whistle to call for help',
      'Rope and a knife',
    ],
  ],
  [
    'Household plan',
    [
      'Everyone knows where to meet',
      'Somebody checks on older neighbours',
      'We know the nearest relief centre and two ways to reach it',
      'Animals have a plan too',
      'Offline copy of the ResQNet map is saved on the phone',
    ],
  ],
];
/** Things only some households need. Each line appears when its box is ticked. */
const HOME: Record<string, [string, string[]]> = {
  baby: [
    'A baby or small child',
    [
      'Milk, diapers and a change of clothes for the child',
      'A paper with the name and phone of a parent in the child’s pocket',
    ],
  ],
  old: [
    'An older person',
    [
      'Spectacles, hearing aid and walking stick within reach',
      'A neighbour has agreed to help on the stairs',
    ],
  ],
  care: [
    'Someone who needs care, medicine or a machine',
    [
      'Doctor’s phone number and a list of medicines and doses',
      'Plan for medical machines when the power fails',
      'Someone with a vehicle has agreed to help us leave early',
    ],
  ],
  animal: [
    'Animals',
    ['Food, rope and a carrier for the animals', 'We asked which relief centre accepts animals'],
  ],
  ground: [
    'We live on the ground floor or near water',
    [
      'Papers and electrical things are stored above knee height',
      'We agreed with an upstairs neighbour where to go',
    ],
  ],
};
interface Home {
  people: number;
  has: string[];
  contacts: string;
}
const KEY = 'resqnet-kit',
  HOME_KEY = 'resqnet-home';
/** Numbers, steps, a household list kept on this device, and help nearby. Works without an account; the text also works offline. */
export default function ReadyPanel() {
  const [place] = usePlace(),
    [picked, setG] = useState<string | null>(null),
    [more, setMore] = useState(false),
    [have, setHave] = useState<string[]>(() => {
      try {
        return JSON.parse(localStorage.getItem(KEY) ?? '[]');
      } catch {
        return [];
      }
    });
  const [home, setHome] = useState<Home>(() => {
      try {
        return { people: 4, has: [], contacts: '', ...JSON.parse(localStorage.getItem(HOME_KEY) ?? '{}') };
      } catch {
        return { people: 4, has: [], contacts: '' };
      }
    }),
    keep = (x: Partial<Home>) => {
      const n = { ...home, ...x };
      setHome(n);
      try {
        localStorage.setItem(HOME_KEY, JSON.stringify(n));
      } catch {
        /* kept until reload */
      }
    };
  const w = useGet<OpenReply<PlaceForecast>>(`/open/weather?lat=${place.lat}&lng=${place.lng}`).value?.data,
    o = w ? outlook(w) : null,
    first = !w
      ? null
      : w.elevationM >= 500 && (o?.rain?.next3 ?? 0) >= 75
        ? 'slide'
        : o?.wind?.level
          ? 'cyclone'
          : o?.rain?.level
            ? 'flood'
            : o?.heat?.level
              ? 'heat'
              : null,
    g = picked ?? first ?? 'flood';
  const extra = Object.keys(HOME)
      .filter(k => home.has.includes(k))
      .flatMap(k => HOME[k][1]),
    kit: [string, string[]][] = extra.length ? [...KIT, ['For your household', extra]] : KIT,
    all = kit.flatMap(k => k[1]),
    tick = (x: string) => {
      const n = have.includes(x) ? have.filter(y => y !== x) : [...have, x];
      setHave(n);
      try {
        localStorage.setItem(KEY, JSON.stringify(n));
      } catch {
        /* kept until reload */
      }
    };
  return (
    <div className="space-y-5" data-testid="ready">
      <section className="panel p-5">
        <Head icon={Phone} title={t('Who to call')} />
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {CALL.slice(0, more ? CALL.length : 5).map(([n, l], i) => (
            <li key={n}>
              <a
                href={`tel:${n.replace(/\s/g, '')}`}
                className={`flex min-h-16 flex-col justify-center border px-4 py-2 ${i === 0 ? 'border-critical bg-critical/10' : 'border-op-border hover:border-brand'}`}
              >
                <b className="font-mono text-xl">{n}</b>
                <span className="text-sm">{t(l)}</span>
              </a>
            </li>
          ))}
        </ul>
        {!more && (
          <button className={`${btn} mt-3`} onClick={() => setMore(true)}>
            {t('More numbers')}
          </button>
        )}
        <p className="mt-3 text-xs text-text-muted">
          {t(
            'ResQNet does not call anyone for you. The numbers are listed on Tamil Nadu government pages and can change.',
          )}
        </p>
      </section>
      <PlaceBar />
      <section className="panel p-5">
        <Head icon={MapPin} title={t('Help near this place')}>
          <button
            className={btn}
            onClick={() => go(`/app/maps/map?at=${place.lat.toFixed(5)},${place.lng.toFixed(5)}`)}
          >
            {t('Open the map')}
          </button>
        </Head>
        <Nearby at={place} />
      </section>
      <section className="panel p-5">
        <Head icon={LifeBuoy} title={t('What to do')} />
        <div role="group" aria-label={t('What to do')} className="mb-3 flex flex-wrap gap-1.5">
          {Object.entries(GUIDE).map(([k, [l]]) => (
            <button
              key={k}
              aria-pressed={g === k}
              className={`${btn} ${g === k ? 'border-brand! bg-brand/15!' : ''}`}
              onClick={() => setG(k)}
            >
              {t(l)}
            </button>
          ))}
        </div>
        {first && !picked && (
          <p className="mb-2 text-sm font-semibold" data-testid="suggested">
            {t('Shown first because of the 7-day forecast for {0}.', [placeName(place) || t('Chosen point')])}
          </p>
        )}
        <ol className="max-w-prose list-decimal space-y-2 pl-6">
          {GUIDE[g][1].map(x => (
            <li key={x}>{t(x)}</li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-text-muted">
          {t(
            'General advice in line with NDMA public guidance. Officials on the spot know more: follow them.',
          )}
        </p>
      </section>
      <section className="panel p-5">
        <Head icon={ClipboardCheck} title={t('Household checklist')}>
          <span className="text-sm">
            {t('{0} of {1} ready', [have.filter(x => all.includes(x)).length, all.length])}
          </span>
          <button className={btn} onClick={() => window.print()}>
            <Printer size={13} aria-hidden className="inline" /> {t('Print')}
          </button>
        </Head>
        <fieldset className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-op-border pb-4 text-sm">
          <legend className="mb-1 font-semibold">{t('Who lives with you?')}</legend>
          <label className="flex min-h-9 items-center gap-2">
            {t('People')}
            <input
              type="number"
              min={1}
              max={30}
              className="w-20"
              value={home.people}
              onChange={e => keep({ people: Math.min(30, Math.max(1, Math.round(+e.target.value) || 1)) })}
            />
          </label>
          {Object.entries(HOME).map(([k, [l]]) => (
            <label key={k} className="flex min-h-9 items-center gap-2">
              <input
                type="checkbox"
                checked={home.has.includes(k)}
                onChange={() =>
                  keep({ has: home.has.includes(k) ? home.has.filter(x => x !== k) : [...home.has, k] })
                }
              />
              {t(l)}
            </label>
          ))}
          <p className="basis-full font-semibold" data-testid="water-need">
            {t('Drinking water to store for 3 days: {0} litres.', [home.people * 12])}
          </p>
        </fieldset>
        <div className="divide-y divide-op-border">
          {kit.map(([h, xs], i) => (
            <details key={h} open={i === 0} className="py-1">
              <summary className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                <span className="grow">{t(h)}</span>
                <span className="text-sm font-normal text-text-muted">
                  {t('{0} of {1} ready', [xs.filter(x => have.includes(x)).length, xs.length])}
                </span>
              </summary>
              {xs.map(x => (
                <label key={x} className="flex min-h-9 items-start gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={have.includes(x)}
                    onChange={() => tick(x)}
                  />
                  {t(x)}
                </label>
              ))}
            </details>
          ))}
        </div>
        <label className="mt-4 block text-sm font-semibold">
          {t('Our own numbers: family, neighbour, doctor')}
          <textarea
            rows={3}
            maxLength={600}
            className="mt-1 block w-full text-sm font-normal"
            value={home.contacts}
            onChange={e => keep({ contacts: e.target.value })}
          />
        </label>
        <p className="mt-3 text-xs text-text-muted">{t('Kept only on this device.')}</p>
      </section>
      <section className="panel p-5">
        <Head icon={Megaphone} title={t('Official warnings')} />
        <OfficialLinks />
      </section>
    </div>
  );
}
