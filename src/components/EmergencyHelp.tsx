import { useEffect, useRef } from 'react';
import { Phone } from 'lucide-react';
import { t } from '../lib/i18n';

/** Shown the moment a message reads like a call for help: no request, login, location or data is waited for. */
export function EmergencyHelp({ message }: { message: string }) {
  const box = useRef<HTMLDivElement>(null);
  // on a small phone the question box fills the screen
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' }); // braces: returning its value would be taken as a cleanup
  }, []);
  return (
    <div
      ref={box}
      role="alert"
      data-testid="emergency"
      className="space-y-2 rounded-lg border-2 border-critical bg-critical/10 p-4"
    >
      <p className="text-base font-bold">{t('This sounds like an emergency. Call 112 now.')}</p>
      {/* a frightened person may type Tamil while the page is in English */}
      {/[\u0b80-\u0bff]/.test(message) && (
        <p lang="ta" className="text-base font-bold">
          அவசரநிலை என்றால் உடனே 112-ஐ அழைக்கவும்.
        </p>
      )}
      <p className="flex flex-wrap gap-2">
        <a
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-critical px-5 font-bold text-ink"
          href="tel:112"
        >
          <Phone size={18} aria-hidden /> {t('Call 112')}
        </a>
        <a
          className="inline-flex min-h-11 items-center rounded-lg border border-critical px-4 font-semibold"
          href="tel:108"
        >
          {t('Ambulance 108')}
        </a>
        <a
          className="inline-flex min-h-11 items-center rounded-lg border border-critical px-4 font-semibold"
          href="tel:101"
        >
          {t('Fire 101')}
        </a>
      </p>
      {/\bsea\b|boat|fisher|trawler|meenavar|padagu|மீனவ|படகு|கடல/i.test(message) && (
        <p>
          <a className="font-bold underline" href="tel:1554">
            {t('At sea: Coast Guard 1554')}
          </a>
        </p>
      )}
      <p className="text-sm">
        {t(
          'ResQNet cannot send responders and has not told anyone. Do not wait for this page. No route or place shown here is known to be safe.',
        )}
      </p>
    </div>
  );
}
