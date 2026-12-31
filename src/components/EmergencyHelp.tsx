import { useEffect, useRef } from 'react';
import { Phone } from 'lucide-react';
import { t } from '../lib/i18n';
import { selfHarm, type Need } from '../shared/emergency';

const other = 'inline-flex min-h-11 items-center rounded-lg border border-critical px-4 font-semibold';
/** For someone who may end their life: a person to talk to first, then what to do in the next minutes. */
function CrisisHelp({ message }: { message: string }) {
  return (
    <>
      <p className="text-base font-bold">
        {t('You do not have to go through this alone. Talk to someone now.')}
      </p>
      {/[\u0b80-\u0bff]/.test(message) && (
        <p lang="ta" className="text-base font-bold">
          நீங்கள் தனியாக இல்லை. இப்போதே 14416 எண்ணில் ஒருவரிடம் பேசுங்கள்.
        </p>
      )}
      <p className="flex flex-wrap gap-2">
        <a
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-critical px-5 font-bold text-ink"
          href="tel:14416"
        >
          <Phone size={18} aria-hidden /> {t('Tele MANAS 14416')}
        </a>
        <a className={other} href="tel:112">
          {t('Call 112')}
        </a>
        <a className={other} href="tel:108">
          {t('Ambulance 108')}
        </a>
      </p>
      <p>{t('Tele MANAS is the free mental health helpline of the government, day and night.')}</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>{t('If something has been swallowed or someone is hurt, call 108 at once.')}</li>
        <li>{t('Go to someone you trust, or ask them to come. Do not stay alone.')}</li>
        <li>{t('Move away from anything that could hurt you, or ask someone to take it away.')}</li>
      </ul>
      <p className="text-sm">
        {t('ResQNet cannot send help and has not told anyone. Please make the call.')}
      </p>
    </>
  );
}

/** What a typed message calls for: the alarm, a question with the same numbers, one quiet line with somebody to talk to, or nothing. */
export function HelpFor({ message, need }: { message: string; need: Need }) {
  if (need === 'alarm') return <EmergencyHelp message={message} />;
  if (need === 'ask')
    return (
      <div
        role="status"
        data-testid="ask-danger"
        className="space-y-2 rounded-lg border-2 border-warning p-4"
      >
        <p className="text-base font-bold">{t('Is someone in danger right now? Call 112.')}</p>
        {/[\u0b80-\u0bff]/.test(message) && (
          <p lang="ta" className="text-base font-bold">
            யாராவது ஆபத்தில் இருக்கிறார்களா? 112-ஐ அழைக்கவும்.
          </p>
        )}
        <p className="flex flex-wrap gap-2">
          <a
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-critical px-5 font-bold text-ink"
            href="tel:112"
          >
            <Phone size={18} aria-hidden /> {t('Call 112')}
          </a>
          <a className={other} href="tel:108">
            {t('Ambulance 108')}
          </a>
          <a className={other} href="tel:14416">
            {t('Someone to talk to: 14416')}
          </a>
        </p>
        <p className="text-sm">{t('ResQNet cannot send help and has not told anyone.')}</p>
      </div>
    );
  if (need === 'none') return null;
  return (
    <p role="status" data-testid="talk" className="rounded-lg border border-op-border p-3 text-sm">
      {t('Having a hard time, or worried about someone? Tele MANAS listens, free, day and night:')}{' '}
      <a className="font-bold underline" href="tel:14416">
        14416
      </a>
      . {t('If a life is at risk, call 112.')}
    </p>
  );
}

/** Shown the moment a message reads like a call for help: no request, login, location or data is waited for. */
export function EmergencyHelp({ message }: { message: string }) {
  const crisis = selfHarm(message);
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
      data-kind={crisis ? 'crisis' : 'danger'}
      className="space-y-2 rounded-lg border-2 border-critical bg-critical/10 p-4"
    >
      {crisis ? <CrisisHelp message={message} /> : <DangerHelp message={message} />}
    </div>
  );
}
function DangerHelp({ message }: { message: string }) {
  return (
    <>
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
        <a className={other} href="tel:108">
          {t('Ambulance 108')}
        </a>
        <a className={other} href="tel:101">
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
      {/* always here: the words for this are often missed, see set I in docs/EVALUATION.md */}
      <p>
        {t(
          'Thinking of ending your life, or afraid that someone will? Talk to Tele MANAS, free, day and night:',
        )}{' '}
        <a className="inline-flex min-h-11 items-center font-bold underline" href="tel:14416">
          14416
        </a>
      </p>
      <p className="text-sm">
        {t(
          'ResQNet cannot send responders and has not told anyone. Do not wait for this page. No route or place shown here is known to be safe.',
        )}
      </p>
    </>
  );
}
