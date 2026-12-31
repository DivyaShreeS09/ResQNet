import React from 'react';
import { LANGS, setLang, t, useLang } from '../lib/i18n';
import { setTheme, useTheme, type Theme } from '../lib/prefs';

/** The approved artwork in its dark and light versions. CSS shows the one that fits, so a theme change needs no reload. */
export const Logo = ({
  kind,
  className = '',
  alt = '',
}: {
  kind: 'logo' | 'nav' | 'emblem';
  className?: string;
  alt?: string;
}) => (
  <>
    <img src={`/brand/${kind}-dark.svg`} alt={alt} className={`only-dark ${className}`} />
    <img src={`/brand/${kind}-light.svg`} alt={alt} className={`only-light ${className}`} />
  </>
);
const tool = 'min-h-9 border border-op-border bg-surface px-2.5 text-xs font-medium hover:border-brand';
export function LangButton() {
  const other = useLang() === 'en' ? 'ta' : 'en'; // named in its own language, so the person who needs it can read it
  return (
    <button lang={other} onClick={() => void setLang(other)} className={tool}>
      {LANGS[other]}
    </button>
  );
}
export function ThemeSelect() {
  const theme = useTheme();
  const names: Record<Theme, string> = { system: t('Auto'), light: t('Light'), dark: t('Dark') };
  return (
    <select
      aria-label={t('Colours')}
      value={theme}
      onChange={e => setTheme(e.target.value as Theme)}
      className="border-op-border! text-xs"
    >
      {(Object.keys(names) as Theme[]).map(k => (
        <option key={k} value={k}>
          {names[k]}
        </option>
      ))}
    </select>
  );
}

/** Line drawings for the workspace heads. Each says what the workspace is about; none of them shows data. */
const ART = {
  contour:
    'M-10 95C60 60 90 130 170 92S290 30 350 66S470 120 570 70M-10 120C70 88 100 152 180 116S300 56 360 92S480 146 570 98M-10 70C50 36 84 104 160 66S284 6 340 40S462 92 570 44M-10 44C44 12 80 78 150 40S276 -18 330 14S456 66 570 18M-10 144C70 112 110 170 190 138S310 80 370 114S490 168 570 122',
  waves:
    'M0 40Q35 15 70 40T140 40T210 40T280 40T350 40T420 40T490 40T560 40M0 66Q35 41 70 66T140 66T210 66T280 66T350 66T420 66T490 66T560 66M0 92Q35 67 70 92T140 92T210 92T280 92T350 92T420 92T490 92T560 92M0 118Q35 93 70 118T140 118T210 118T280 118T350 118T420 118T490 118T560 118',
  network:
    'M120 90L210 40L300 84L400 34L500 78M210 40L230 118L300 84L390 122L500 78M400 34L390 122M112 90a8 8 0 1 0 16 0a8 8 0 1 0-16 0M202 40a8 8 0 1 0 16 0a8 8 0 1 0-16 0M222 118a8 8 0 1 0 16 0a8 8 0 1 0-16 0M290 84a10 10 0 1 0 20 0a10 10 0 1 0-20 0M392 34a8 8 0 1 0 16 0a8 8 0 1 0-16 0M382 122a8 8 0 1 0 16 0a8 8 0 1 0-16 0M492 78a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  orbit:
    'M180 74a170 52 -14 1 0 330-60a170 52 -14 1 0-330 60M270 74a74 74 0 1 0 148 0a74 74 0 1 0-148 0M300 74a44 74 0 1 0 88 0a44 74 0 1 0-88 0M270 74H418M280 40H408M280 108H408M344 0V148',
  pulse:
    'M0 82H150L168 62L186 102L212 22L240 130L262 66L276 82H400L414 68L428 92L444 82H570M0 30H570M0 56H570M0 110H570M60 0V148M120 0V148M180 0V148M240 0V148M300 0V148M360 0V148M420 0V148M480 0V148',
  route:
    'M90 120C150 120 140 60 210 60S290 104 350 92S420 26 500 30M90 120C180 150 260 132 330 124S460 100 500 30M82 120a8 8 0 1 0 16 0a8 8 0 1 0-16 0M500 40C486 24 486 8 500 8S514 24 500 40M494 20a6 6 0 1 0 12 0a6 6 0 1 0-12 0M0 100L140 10M40 148L240 0M160 148L360 0M280 148L480 0M400 148L570 20',
  relief:
    'M60 148L190 40L250 90L330 14L430 100L480 66L570 148M100 148L192 72L246 116L330 44L426 126L478 96L540 148M150 148L194 104L240 142L330 78L400 148',
  grid: 'M150 148V66H196V148M206 148V38H262V148M272 148V84H310V148M320 148V20H372V148M382 148V58H430V148M440 148V96H492V148M220 54H248M220 72H248M220 90H248M334 38H358M334 56H358M334 74H358M334 92H358M396 76H416M396 94H416M0 147H570',
  sheet:
    'M160 24H520M160 52H520M160 80H520M160 108H520M160 136H520M160 24V136M250 24V136M370 24V136M450 24V136M520 24V136M176 38H230M266 38H340M176 66H214M266 66H352M176 94H236M266 94H320M176 122H220M266 122H346',
} as const;
export type Art = keyof typeof ART;
/** The one visible heading of a workspace. */
export const SpaceHead = ({
  icon: Icon,
  title,
  sub,
  art,
  accent,
  children,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  sub?: string;
  art: Art;
  accent?: string;
  children?: React.ReactNode;
}) => (
  <div
    className="space-head border-b border-op-border bg-surface px-4 py-3 lg:px-6"
    style={{ '--accent': accent ?? 'var(--color-brand)' } as React.CSSProperties}
  >
    <svg
      aria-hidden
      className="space-art"
      viewBox="0 0 570 148"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      <path d={ART[art]} />
    </svg>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <span
        aria-hidden
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-surface"
        style={{ color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 45%, transparent)' }}
      >
        <Icon size={21} />
      </span>
      <div className="min-w-0 grow basis-52">
        <h1 className="text-xl font-semibold leading-tight sm:text-2xl tracking-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-[13px] text-text-muted max-sm:sr-only">{sub}</p>}
      </div>
      {children}
    </div>
  </div>
);
