import { ClipboardCheck, House, LifeBuoy, Phone } from 'lucide-react';
import { t } from '../../lib/i18n';
import { go } from '../../lib/router';
import { btn, Head } from '../../components/ui';
import { NEARBY } from '../../shared/places';
import { PlaceBar, usePlace } from '../../components/Place';
import { Nearby } from '../../components/PlaceFinder';

const STEPS: [string, string[]][] = [
  [
    'Before you go home',
    [
      'Go back only when officials say that the way and the house are safe.',
      'Look at the building from outside first. Do not enter if walls lean or have new wide cracks.',
      'Stay away from fallen power lines and tell the electricity board.',
    ],
  ],
  [
    'The first hours at home',
    [
      'Keep the main power and gas off until a trained person has checked them.',
      'Look out for snakes and sharp things in mud and water.',
      'Throw away food that touched flood water. Boil water or use sealed bottles.',
      'Wash hands often. See a doctor for fever, loose motions or a wound that touched dirty water.',
    ],
  ],
  [
    'Records for help and insurance',
    [
      'Photograph damage before you clean up, with the date.',
      'Keep bills for repairs, medicine and shelter.',
      'Ask the village administrative officer or taluk office how to apply for relief. ResQNet cannot pay or decide relief.',
    ],
  ],
];
/** Recovery for residents. General advice; nothing here is measured. */
export default function AfterPanel() {
  const [place] = usePlace();
  return (
    <div className="space-y-5" data-testid="after">
      <div className="grid gap-4 lg:grid-cols-3">
        {STEPS.map(([h, xs], i) => (
          <section key={h} className="panel p-5">
            <Head icon={[House, LifeBuoy, ClipboardCheck][i]} title={t(h)} />
            <ul className="list-disc space-y-2 pl-5 text-sm">
              {xs.map(x => (
                <li key={x}>{t(x)}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="text-xs text-text-muted">
        {t('General advice in line with NDMA public guidance. Officials on the spot know more: follow them.')}
      </p>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Phone size={15} aria-hidden className="text-brand" />
        {t('State disaster helpline: 1070')} · {t('Emergency: call 112')}
        <button className={btn} onClick={() => go('/app/respond/report')}>
          {t('Report damage or a need')}
        </button>
        <button className={btn} onClick={() => go('/app/recover/outcomes')}>
          {t('Was the forecast right?')}
        </button>
      </p>
      <PlaceBar />
      <section className="panel p-5">
        <Head icon={LifeBuoy} title={t('Help near this place')} />
        <Nearby at={place} start={'hospital' as keyof typeof NEARBY} />
      </section>
    </div>
  );
}
