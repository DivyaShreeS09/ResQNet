import React, { useCallback, useEffect, useState } from 'react';
import L from 'leaflet';
import LocalMap from '../../components/LocalMap';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  forgetReport,
  newSecret,
  savedReports,
  saveReport,
  sendWaiting,
  type SavedReport,
} from '../../lib/offlineReports';
import { btn, field, primary } from '../../components/ui';
import { HAZARD_TYPES } from '../../shared/incidents';
import { EmergencyHelp } from '../../components/EmergencyHelp';
import { emergency } from '../../shared/emergency';

const picked = () => {
  const [lat, lng] = (new URLSearchParams(window.location.search).get('at') ?? '').split(',').map(Number);
  return lat && lng ? { lat, lng } : null;
}; // a place chosen on the map
const MAX_BYTES = 3_000_000,
  MAX_PHOTOS = 3;
const STATE: Record<SavedReport['state'], string> = {
  queued: 'Saved on this device. NOT sent yet.',
  received: 'Received by ResQNet.',
  refused: 'Not accepted by the server.',
};
interface Track {
  status: string;
  receivedAt: string;
  reviewedAt: string | null;
  routed: boolean;
  photos: number;
}

/** Public intake: works without an account and without a connection. Location is read only when the person presses the button. */
export default function ReportForm() {
  const { me, config } = useAuth();
  const demo = Boolean(config?.demo);
  const user = me?.id ?? null;
  const [f, setF] = useState({
    hazardType: 'flood',
    severity: 'high',
    description: '',
    locationText: '',
    contactPhone: '',
  });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(picked);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<SavedReport[]>([]);

  const flush = useCallback(() => sendWaiting(user).then(setSaved, () => {}), [user]);
  useEffect(() => {
    void savedReports().then(setSaved, () => {});
    void flush();
    window.addEventListener('online', flush);
    const every = setInterval(flush, 60_000);
    return () => {
      window.removeEventListener('online', flush);
      clearInterval(every);
    };
  }, [flush]);

  const [mapOpen, setMapOpen] = useState(false);
  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setResult({ ok: false, text: t('Could not read your location. Describe it in words instead.') }),
    );
  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    const good = files
      .filter(x => ['image/jpeg', 'image/png'].includes(x.type) && x.size <= MAX_BYTES)
      .slice(0, MAX_PHOTOS);
    setPhotos(good);
    setResult(
      good.length < files.length
        ? {
            ok: false,
            text: t('Only {0} JPEG or PNG photos of up to 3 MB each can be added. {1} left out.', [
              MAX_PHOTOS,
              files.length - good.length,
            ]),
          }
        : null,
    );
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    if (!pos && !f.locationText.trim()) {
      setResult({ ok: false, text: t('Please share your location or describe it.') });
      return;
    }
    setBusy(true);
    const id = `web-${crypto.randomUUID()}`,
      code = newSecret();
    const body: Record<string, unknown> = {
      hazardType: f.hazardType,
      severity: f.severity,
      description: f.description,
      clientRequestId: id,
      trackingCode: code,
      ...(demo ? { demoAcknowledged: true } : {}),
    };
    if (pos) body.location = pos;
    if (f.locationText.trim()) body.locationText = f.locationText.trim();
    if (f.contactPhone.trim()) body.contactPhone = f.contactPhone.trim();
    const entry: SavedReport = {
      id,
      code,
      userId: user,
      savedAt: new Date().toISOString(),
      hazardType: f.hazardType,
      state: 'queued',
      body,
      photos: await Promise.all(photos.map(async x => ({ type: x.type, data: await x.arrayBuffer() }))),
    };
    try {
      await saveReport(entry);
      const all = await sendWaiting(user);
      setSaved(all);
      const r = all.find(x => x.id === id)!;
      if (r.state === 'refused') {
        setResult({ ok: false, text: t('Your report was NOT submitted: {0}', [r.problem && t(r.problem)]) });
        await forgetReport(id);
        setSaved(await savedReports());
        return;
      } // the form keeps the text so it can be corrected
      setResult(
        r.state === 'received'
          ? {
              ok: true,
              text: demo
                ? t('DEMONSTRATION: stored for practice only. Nobody will act on it. In danger, call 112.')
                : t(
                    'Your report has been RECEIVED by ResQNet. This does not mean responders have been dispatched or told. In danger, call 112. Reference: {0}{1}',
                    [r.reportId, r.photos.length ? t(' Some photos are still waiting to be sent.') : ''],
                  ),
            }
          : {
              ok: false,
              text: t(
                'Your report was NOT submitted. It is saved on this device and will be sent when ResQNet can be reached and this page is open. If anyone is in danger call 112.',
              ),
            },
      );
      setF(x => ({ ...x, description: '' }));
      setPhotos([]);
    } catch {
      // storage blocked (for example private browsing): send directly, without the safety net
      try {
        const r = await api('/reports', { method: 'POST', body });
        setResult({
          ok: true,
          text: t(
            'Your report was received. Reference: {0}. This browser does not allow saving, so photos were not sent and this page cannot follow the report. Tracking code: {1} In danger, call 112.',
            [r.id, code],
          ),
        });
        setF(x => ({ ...x, description: '' }));
      } catch (e2) {
        setResult({
          ok: false,
          text: t(
            'Your report was NOT submitted and could not be saved on this device: {0} If anyone is in danger call 112.',
            [(e2 as ApiError).message],
          ),
        });
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-6">
      <form onSubmit={submit} className="space-y-3" aria-labelledby="rf-h">
        <h2 id="rf-h" className="text-lg font-semibold">
          {t('Report an incident')}
        </h2>
        <p className="border border-critical/40 bg-critical/10 p-3 text-sm">
          <strong>{t('In immediate danger? Call 112.')}</strong>{' '}
          {t(
            'This form sends a report to ResQNet only. Submitting does not dispatch responders and nobody is guaranteed to read it in time.',
          )}
        </p>
        <label className="block text-sm">
          {t('Type')}
          <select
            className={field}
            value={f.hazardType}
            onChange={e => setF({ ...f, hazardType: e.target.value })}
          >
            {HAZARD_TYPES.map(h => (
              <option key={h} value={h}>
                {nice(h)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {t('How severe does it look?')}
          <select
            className={field}
            value={f.severity}
            onChange={e => setF({ ...f, severity: e.target.value })}
          >
            {['low', 'medium', 'high', 'critical'].map(s => (
              <option key={s} value={s}>
                {nice(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {t('What is happening?')}
          <textarea
            required
            maxLength={2000}
            rows={4}
            className={field}
            value={f.description}
            onChange={e => setF({ ...f, description: e.target.value })}
          />
        </label>
        {emergency(f.description) && <EmergencyHelp message={f.description} />}
        <div className="text-sm space-y-2">
          {demo ? (
            <button type="button" onClick={() => setPos({ lat: 13.1, lng: 80.24 })} className={btn}>
              {t('Use a practice location')}
            </button>
          ) : (
            <button type="button" onClick={locate} className={btn}>
              {t('Use my current location')}
            </button>
          )}{' '}
          {!demo && (
            <button
              type="button"
              aria-expanded={mapOpen}
              onClick={() => setMapOpen(!mapOpen)}
              className={btn}
            >
              {t('Pick pin on map')}
            </button>
          )}
          {pos && (
            <span className="ml-2 text-text-muted">
              {t('Location {0}, {1} will be sent with this report.', [
                pos.lat.toFixed(4),
                pos.lng.toFixed(4),
              ])}{' '}
              <button type="button" className="underline" onClick={() => setPos(null)}>
                {t('Remove')}
              </button>
            </span>
          )}
          {mapOpen && (
            <LocalMap
              label={t('Map: select the place of the incident')}
              center={pos ? [pos.lat, pos.lng] : [13.0, 80.22]}
              zoom={13}
              chennai
              className="h-64"
              deps={[pos]}
              draw={(g, m) => {
                if (pos)
                  L.marker(pos, {
                    keyboard: false,
                    alt: t('Place of the incident'),
                    icon: L.divIcon({ className: 'route-pin', html: '!', iconSize: [24, 24] }),
                  }).addTo(g);
                m.off('click').on('click', e => setPos({ lat: e.latlng.lat, lng: e.latlng.lng }));
              }}
            />
          )}
          <label className="block">
            {t('Or describe the place')}
            <input
              className={field}
              maxLength={300}
              value={f.locationText}
              onChange={e => setF({ ...f, locationText: e.target.value })}
            />
          </label>
        </div>
        {!demo && (
          <>
            <label className="block text-sm">
              {t('Phone for responders (optional; shared only with authorised staff for your area)')}
              <input
                inputMode="tel"
                className={field}
                value={f.contactPhone}
                onChange={e => setF({ ...f, contactPhone: e.target.value })}
              />
            </label>
            <label className="block text-sm">
              {t(
                'Photos (optional, up to 3; location and camera details are removed, but faces and number plates are not)',
              )}
              <span
                className={`${btn} mt-1 flex w-fit cursor-pointer items-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand`}
              >
                {t('Choose photos')}
                <input
                  key={photos.length ? 'has' : 'none'}
                  type="file"
                  accept="image/jpeg,image/png"
                  multiple
                  onChange={pick}
                  className="sr-only"
                />
              </span>
            </label>
            {photos.length > 0 && (
              <p className="text-xs text-text-muted">{t('{0} photo(s) ready.', [photos.length])}</p>
            )}
          </>
        )}
        {demo && (
          <label className="flex items-start gap-2 border border-info/50 p-3 text-sm">
            <input type="checkbox" required className="mt-1" />
            <span>
              {t(
                'I understand this is a demonstration. My report reaches nobody, and I will not write real names, numbers or addresses.',
              )}
            </span>
          </label>
        )}
        <button disabled={busy} className={primary}>
          {busy ? t('Sending…') : t('Send report')}
        </button>
        {result && (
          <p
            role="status"
            className={`flex gap-2 border-2 p-3 text-sm ${result.ok ? 'border-safe' : 'border-critical'}`}
          >
            {result.ok ? (
              <CircleCheck size={18} aria-hidden className="shrink-0 text-safe" />
            ) : (
              <TriangleAlert size={18} aria-hidden className="shrink-0 text-critical" />
            )}
            <span>{result.text}</span>
          </p>
        )}
      </form>
      <section aria-labelledby="rs-h" className="max-w-xl space-y-2">
        <h2 id="rs-h" className="text-lg font-semibold">
          {t('Reports from this device')}
        </h2>
        {saved.length === 0 ? (
          <p className="text-sm text-text-muted">{t('None yet.')}</p>
        ) : (
          <ul className="space-y-2" data-testid="device-reports">
            {saved.map(r => (
              <DeviceReport
                key={r.id}
                r={r}
                onSend={flush}
                onForget={async () => {
                  await forgetReport(r.id);
                  setSaved(await savedReports());
                }}
              />
            ))}
          </ul>
        )}
        <CodeLookup />
      </section>
    </div>
  );
}

const describe = (x: Track) =>
  [
    `${nice(x.status)}.`,
    x.reviewedAt
      ? t('Reviewed by a person on {0}.', [when(x.reviewedAt)])
      : t('No person has reviewed it yet.'),
    !x.routed && t('Not matched to a district.'),
    x.photos > 0 && t('{0} photo(s) stored.', [x.photos]),
    t('ResQNet does not send responders.'),
  ]
    .filter(Boolean)
    .join(' ');
const track = (trackingCode: string) =>
  api<{ data: Track }>('/reports/track', { method: 'POST', body: { trackingCode }, auth: false }).then(
    x => describe(x.data),
    e => (e as Error).message,
  );
const withdraw = (trackingCode: string) =>
  api('/reports/withdraw-details', { method: 'POST', body: { trackingCode }, auth: false }).then(
    () => t('Your phone number and photos were deleted from ResQNet. The report itself stays.'),
    e => (e as Error).message,
  );

function DeviceReport({
  r,
  onSend,
  onForget,
}: {
  r: SavedReport;
  onSend: () => Promise<void>;
  onForget: () => void;
  key?: string;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const waiting = r.state === 'queued' || r.photos.length > 0;
  return (
    <li className="border border-op-border p-3 text-sm">
      <b>{nice(r.hazardType)}</b> <span className="text-text-muted">{when(r.savedAt)}</span>
      <p className={r.state === 'received' ? '' : 'text-warning'}>
        {t(STATE[r.state])}
        {r.problem ? ` ${t(r.problem)}` : ''}
      </p>
      {msg && <p role="status">{t('Status: {0}', [msg])}</p>}
      {r.state === 'received' && (
        <details className="text-xs text-text-muted">
          <summary>{t('Tracking code')}</summary>
          <code className="break-all">{r.code}</code>
          <p>{t('Anyone with this code can see the status. Keep it private.')}</p>
        </details>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {waiting && (
          <button className={btn} onClick={() => void onSend()}>
            {t('Send now')}
          </button>
        )}
        {r.state === 'received' && (
          <button className={btn} onClick={async () => setMsg(await track(r.code))}>
            {t('Check status')}
          </button>
        )}
        {r.state === 'received' && (
          <button className={btn} onClick={async () => setMsg(await withdraw(r.code))}>
            {t('Delete my phone number and photos')}
          </button>
        )}
        {sure ? (
          <>
            <button className={btn} onClick={onForget}>
              {r.state === 'queued' ? t('Yes, delete the unsent report') : t('Yes, remove from this device')}
            </button>
            <button className={btn} onClick={() => setSure(false)}>
              {t('Keep')}
            </button>
          </>
        ) : (
          <button className={btn} onClick={() => setSure(true)}>
            {t('Remove')}
          </button>
        )}
      </div>
    </li>
  );
}
function CodeLookup() {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="text-sm"
      onSubmit={async e => {
        e.preventDefault();
        setMsg(await track(code.trim()));
      }}
    >
      <label>
        {t('Check a report with its tracking code')}
        <input
          className={field}
          value={code}
          onChange={e => setCode(e.target.value)}
          pattern="\s*[a-f0-9]{32}\s*"
          required
          title={t('32 letters and numbers')}
        />
      </label>
      <button className={`${btn} mt-2`}>{t('Check')}</button>
      {msg && <p role="status">{t('Status: {0}', [msg])}</p>}
    </form>
  );
}
