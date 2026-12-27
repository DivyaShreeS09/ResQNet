import { t } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { useDark } from '../../lib/prefs';
import Chart from '../../components/Chart';
import { SourceNote, Waiting, type OpenReply } from '../../components/OpenSource';
import { SKILL } from '../../shared/outlook';

interface River {
  river: string;
  place: string;
  time: string[];
  flow: (number | null)[];
}
/** The free river model, for study by staff. It failed our test, so visitors get no river forecast. */
export default function RiverStudy() {
  const s = useGet<OpenReply<River[]>>('/open/rivers'),
    dark = useDark(),
    today = new Date().toISOString().slice(0, 10),
    { tp, floods, fp } = SKILL.river.events,
    more = SKILL.river.withRain;
  return (
    <section className="panel mt-5 space-y-4 p-5 text-sm" data-testid="river-study">
      <h3 className="font-semibold">{t('River model (research only)')}</h3>
      <p className="max-w-prose">
        {t(
          'Do not act on these curves. At 8 gauges the model showed {0} of {1} real floods, with {2} false alarms. Adding measured rain upstream gave {3} caught and {4} false alarms, which is no better. It does not know the water let out of dams.',
          [tp, floods, fp, more.tp, more.fp],
        )}
      </p>
      {!s.value ? (
        <Waiting s={s} what={t('River flow')} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
            {s.value.data.map(r => (
              <Chart
                key={r.river}
                height={150}
                title={`${t(r.river)}, ${t(r.place)}`}
                unit="m³/s"
                labels={r.time}
                now={r.time.indexOf(today)}
                tick={(l, i) => (i % 10 === 0 ? l.slice(5) : null)}
                lines={[{ name: t('Modelled flow'), colour: dark ? '#4f9bd9' : '#1d5f96', values: r.flow }]}
              />
            ))}
          </div>
          <SourceNote r={s.value} />
          <p className="text-xs text-text-muted">
            {t('Flood dates used to test this model: INDOFLOODS 1.0, CC BY 4.0.')}{' '}
            <a
              className="underline"
              href="https://doi.org/10.1175/BAMS-D-24-0008.1"
              target="_blank"
              rel="noreferrer"
            >
              Kuntla &amp; Saharia (2025), BAMS 106(2) E333–E343
            </a>
          </p>
        </>
      )}
    </section>
  );
}
