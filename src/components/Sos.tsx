import { useState } from 'react';
import { Phone, PhoneCall } from 'lucide-react';
import { t } from '../lib/i18n';
import { go } from '../lib/router';
import { btn, Modal } from './ui';

const NUMBERS = [
  ['112', 'Any emergency'],
  ['108', 'Ambulance'],
  ['101', 'Fire and rescue'],
  ['1077', 'District disaster helpline'],
  ['14416', 'Mental health helpline, free, day and night'],
] as const;
const LINKS = [
  ['/app/prepare/ready', 'What to do in each danger'],
  ['/app/prepare/hospitals', 'Hospitals near you'],
  ['/app/respond/report', 'Report an incident'],
] as const;
/** Always in reach on every page. It opens the numbers; it does not call or send anything by itself. */
export default function Sos({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={`flex min-h-11 items-center justify-center gap-2 rounded-md border border-critical bg-critical/12 px-3 text-sm font-bold text-critical hover:bg-critical/20 ${className}`}
      >
        <PhoneCall size={16} aria-hidden /> {t('Emergency 112')}
      </button>
      {open && (
        <Modal title={t('In danger? Call now')} onClose={() => setOpen(false)}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {NUMBERS.map(([n, l], i) => (
              <li key={n}>
                <a
                  href={`tel:${n}`}
                  className={`flex min-h-16 items-center gap-3 border px-4 py-2 ${i ? 'border-op-border hover:border-brand' : 'border-critical bg-critical/10'}`}
                >
                  <Phone size={18} aria-hidden />
                  <span>
                    <b className="block font-mono text-xl">{n}</b>
                    <span className="text-sm">{t(l)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="text-sm">
            {t('ResQNet does not send help. It stores reports for authorised staff to read.')}
          </p>
          <p className="flex flex-wrap gap-2">
            {LINKS.map(([to, l]) => (
              <button
                key={to}
                className={btn}
                onClick={() => {
                  setOpen(false);
                  go(to);
                }}
              >
                {t(l)}
              </button>
            ))}
          </p>
        </Modal>
      )}
    </>
  );
}
