import { useState } from 'react';
import { FileUp, History, TriangleAlert } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useListing } from '../../lib/useApi';
import { DataGate } from '../../components/Provenance';
import { AreaSelect, type Area, btn, field, Head, primary, useAction } from '../../components/ui';
import { CLASS_LABEL, LICENCE } from './DataCoverage';

interface Source {
  id: string;
  organisation: string;
  name: string;
  classification: string;
  licence: string;
}
interface Preview {
  batchId: string;
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
  sample: { index: number; reasons: string[] }[];
}
interface Batch {
  id: string;
  sourceId: string;
  kind: string;
  filename: string | null;
  datasetVersion: string | null;
  status: 'previewed' | 'committed' | 'rolled_back';
  createdBy: string;
  createdAt: string;
  summary: { total: number; imported?: number; quarantined?: number };
  waiting: number;
}
const KIND = {
  admin_boundaries: 'Boundaries of areas',
  facilities: 'Hospitals, relief centres and other places',
  data_records: 'Measurements and warnings',
} as const;
const CLEAR = ['open_licence_confirmed', 'permission_granted'],
  TYPES = ['csv', 'json', 'geojson'];
/** The server's short codes in plain words: "duplicate_in_file" becomes "duplicate in file". */
const words = (r: string) => r.replace(/_/g, ' ');

/** Loads a publisher's file in two steps, check then import. The server decides who may do it, where, and that a second person verifies. */
export default function ImportPanel() {
  const { me, may } = useAuth();
  const sources = useListing<Source>('/sources'),
    past = useListing<Batch>('/admin/data/imports');
  const all = useListing<Area>('/areas').value?.data ?? [],
    statewide = Boolean(
      me?.assignments.some(
        a =>
          a.permissions?.includes('data.import') &&
          (!a.areaId || all.find(x => x.id === a.areaId)?.level === 'state'),
      ),
    );
  const areas = all.filter(a => a.level === 'state' || a.level === 'district');
  const [sourceId, setSource] = useState(''),
    [kind, setKind] = useState<keyof typeof KIND>('facilities'),
    [file, setFile] = useState<File | null>(null),
    [version, setVersion] = useState(''),
    [area, setArea] = useState(''),
    [allowed, setAllowed] = useState(false),
    [seen, setSeen] = useState<Preview | null>(null);
  const act = useAction();
  const src = sources.value?.data.find(s => s.id === sourceId),
    unclear = Boolean(src && !CLEAR.includes(src.licence));
  const change = (f: () => void) => {
    f();
    setSeen(null);
  };
  const pick = (el: HTMLInputElement) => {
    const f = el.files?.[0] ?? null;
    el.setCustomValidity(
      !f
        ? ''
        : !TYPES.includes(f.name.split('.').pop()!.toLowerCase())
          ? t('This file type is not accepted. Choose a CSV, JSON or GeoJSON file.')
          : f.size > 5_000_000
            ? t('This file is larger than 5 MB.')
            : '',
    );
    change(() => setFile(f));
  };
  const check = () =>
    act.run(async () => {
      setSeen(null);
      const q = new URLSearchParams({
        kind,
        format: file!.name.split('.').pop()!.toLowerCase(),
        sourceId,
        filename: file!.name.slice(0, 200),
        ...(version ? { datasetVersion: version } : {}),
        ...(area ? { scopeAreaId: area } : {}),
      });
      setSeen(
        await api<Preview & { success: boolean }>(`/admin/data/imports/preview?${q}`, {
          method: 'POST',
          body: file,
        }),
      );
    });
  const [stored, setStored] = useState('');
  const commit = () =>
    act.run(async () => {
      const r = await api<{ imported: number; quarantined: number }>(
        `/admin/data/imports/${seen!.batchId}/commit`,
        { method: 'POST', body: file },
      );
      setSeen(null);
      setStored(
        t(
          'Stored as unverified: {0}. Set aside for review: {1}. A different authorised person must verify them before the public sees them.',
          [r.imported, r.quarantined],
        ),
      );
      await past.reload();
    });
  return (
    <div className="space-y-4" data-testid="imports">
      <p
        role="note"
        className="flex items-start gap-2 border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
      >
        <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-warning" />
        <span>
          <b>{t('Imported records are not official approval')}.</b>{' '}
          {t(
            'They stay hidden from the public until a different authorised person has compared them with the published file. ResQNet cannot tell whether a file is genuine. Import only files you received or downloaded from the publisher yourself.',
          )}
        </span>
      </p>
      <section className="panel p-5">
        <Head icon={FileUp} title={t('Import a dataset file')} id="im-h" />
        <form
          aria-labelledby="im-h"
          className="grid max-w-4xl gap-4 text-sm md:grid-cols-2"
          onSubmit={e => {
            e.preventDefault();
            setStored('');
            void check();
          }}
        >
          <label className="block md:col-span-2">
            {t('Publisher and dataset')}
            <select
              required
              name="source"
              className={field}
              value={sourceId}
              onChange={e => {
                const v = e.target.value;
                change(() => {
                  setSource(v);
                  setAllowed(false);
                });
              }}
            >
              <option value="">{t('Choose…')}</option>
              {(sources.value?.data ?? []).map(s => (
                <option key={s.id} value={s.id}>
                  {s.organisation}: {s.name}
                </option>
              ))}
            </select>
          </label>
          {src && (
            <p className="text-xs text-text-muted md:col-span-2">
              {t('Kind of source: {0}. Licence: {1}.', [
                t(CLASS_LABEL[src.classification] ?? src.classification),
                t(LICENCE[src.licence] ?? src.licence),
              ])}
              {unclear &&
                ` ${t('Without a confirmed licence its records stay off the public pages, even after a second person has verified them.')}`}
            </p>
          )}
          <label className="block">
            {t('What the file holds')}
            <select
              name="kind"
              className={field}
              value={kind}
              onChange={e => {
                const v = e.target.value as keyof typeof KIND;
                change(() => setKind(v));
              }}
            >
              {Object.entries(KIND).map(([k, l]) => (
                <option key={k} value={k}>
                  {t(l)}
                </option>
              ))}
            </select>
          </label>
          {statewide ? (
            <label className="block">
              {t('Area the file may change')}
              <select
                name="area"
                className={field}
                value={area}
                onChange={e => {
                  const v = e.target.value;
                  change(() => setArea(v));
                }}
              >
                <option value="">{t('Everywhere')}</option>
                {areas.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({nice(a.level)})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <AreaSelect
              perm="data.import"
              label={t('Area the file may change')}
              value={area}
              onChange={v => change(() => setArea(v))}
            />
          )}
          <label className="block">
            {t('File (CSV, JSON or GeoJSON, up to 5 MB)')}
            <input
              required
              type="file"
              name="file"
              accept=".csv,.json,.geojson"
              className={field}
              onChange={e => pick(e.target)}
            />
          </label>
          <label className="block">
            {t('Version or date of the file')}
            <input
              required
              name="version"
              maxLength={60}
              autoCorrect="off"
              spellCheck={false}
              className={field}
              value={version}
              onChange={e => {
                const v = e.target.value;
                change(() => setVersion(v));
              }}
            />
          </label>
          {unclear && (
            <label className="flex items-start gap-2 md:col-span-2">
              <input
                required
                type="checkbox"
                className="mt-1"
                checked={allowed}
                onChange={e => setAllowed(e.target.checked)}
              />
              {t(
                'The right to reuse this source is not confirmed. I have permission to store this file here.',
              )}
            </label>
          )}
          <div className="space-y-2 md:col-span-2">
            <button type="submit" className={primary} disabled={act.busy}>
              {act.busy ? t('Checking the file…') : t('Check the file')}
            </button>
            {act.note}
            {stored && (
              <p role="status" className="text-sm">
                {stored}
              </p>
            )}
          </div>
        </form>
        {seen && (
          <section
            aria-label={t('Result of the check')}
            className="mt-4 space-y-3 border-t border-op-border pt-4 text-sm"
            data-testid="import-preview"
          >
            <h3 className="font-semibold">{t('Result of the check')}</h3>
            <p role="status">
              {t('{0} rows: {1} can be imported, {2} cannot, {3} of those are already held.', [
                seen.total,
                seen.valid,
                seen.invalid,
                seen.duplicates,
              ])}{' '}
              <b>{t('Nothing has been stored yet.')}</b>
            </p>
            {seen.sample.length > 0 && (
              <details open>
                <summary className="cursor-pointer font-semibold">{t('Rows with a problem')}</summary>
                <ul className="mt-1 list-disc pl-5">
                  {seen.sample.map(r => (
                    <li key={r.index}>{t('Row {0}: {1}', [r.index + 1, r.reasons.map(words).join(', ')])}</li>
                  ))}
                </ul>
              </details>
            )}
            <p className="text-xs text-text-muted">
              {t('The person who verifies needs a role that covers the same area.')}
            </p>
            {seen.valid > 0 && (
              <button type="button" className={primary} disabled={act.busy} onClick={() => void commit()}>
                {t('Import {0} rows as unverified', [seen.valid])}
              </button>
            )}
          </section>
        )}
      </section>
      <section className="panel p-5">
        <Head icon={History} title={t('Earlier imports')} />
        <DataGate label={t('Earlier imports')} state={past}>
          {rows => (
            <ul className="space-y-3">
              {rows.map(b => (
                <Past
                  key={b.id}
                  b={b}
                  source={sources.value?.data.find(s => s.id === b.sourceId)}
                  own={b.createdBy === me?.id}
                  verifier={may('data.verify')}
                  reload={past.reload}
                />
              ))}
            </ul>
          )}
        </DataGate>
      </section>
    </div>
  );
}

function Past({
  b,
  source,
  own,
  verifier,
  reload,
}: {
  b: Batch;
  source?: Source;
  own: boolean;
  verifier: boolean;
  reload: () => Promise<void>;
  key?: string;
}) {
  const [note, setNote] = useState(''),
    [done, setDone] = useState('');
  const act = useAction();
  const live = b.status === 'committed';
  const verify = () =>
    act.run(async () => {
      const r = await api<{ verified: number; blocked: number }>('/admin/data/verify', {
        method: 'POST',
        body: { importBatchId: b.id, note },
      });
      setDone(t('Verified: {0}. Left unverified because a data rule failed: {1}.', [r.verified, r.blocked]));
      await reload();
    });
  const withdraw = () =>
    window.confirm(
      t('Withdraw all records of this import? They leave every public page. Nothing is deleted.'),
    ) &&
    act.run(async () => {
      const r = await api<{ withdrawn: number }>(`/admin/data/imports/${b.id}/rollback`, { method: 'POST' });
      setDone(t('Withdrawn: {0} records.', [r.withdrawn]));
      await reload();
    });
  return (
    <li className="space-y-2 border border-op-border p-3 text-sm" data-testid="import-batch">
      <p>
        <b>{source ? `${source.organisation}: ${source.name}` : nice(b.kind)}</b>
        <br />
        <span className="text-xs text-text-muted">
          {t(KIND[b.kind as keyof typeof KIND])} · {b.filename ?? '–'} · {b.datasetVersion ?? '–'} ·{' '}
          {when(b.createdAt)}
        </span>
      </p>
      <p>
        <b>
          {b.status === 'previewed'
            ? t('checked, not stored')
            : b.status === 'rolled_back'
              ? t('withdrawn')
              : b.waiting
                ? t('{0} rows wait for a second person', [b.waiting])
                : t('nothing waits for a check')}
        </b>
      </p>
      {live &&
        b.waiting > 0 &&
        verifier &&
        (own ? (
          <p className="text-xs">{t('You imported this file, so another person must verify it.')}</p>
        ) : (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={e => {
              e.preventDefault();
              void verify();
            }}
          >
            <label className="grow basis-72">
              {t('What did you compare it with? (at least 10 characters)')}
              <input
                required
                minLength={10}
                maxLength={400}
                className={field}
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </label>
            <button type="submit" className={btn} disabled={act.busy}>
              {t('I compared the records with the published file: verify')}
            </button>
          </form>
        ))}
      {live && (
        <button type="button" className={btn} disabled={act.busy} onClick={() => void withdraw()}>
          {t('Withdraw this import')}
        </button>
      )}
      {act.note}
      {done && <p role="status">{done}</p>}
    </li>
  );
}
