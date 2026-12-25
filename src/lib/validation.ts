import { t } from './i18n';

/** The browser's own form messages follow the browser's language, not ours. This gives them our wording and tells screen readers which field is wrong. */
const say = (e: HTMLInputElement) => {
  const v = e.validity;
  return v.valueMissing
    ? t(
        e.type === 'checkbox'
          ? 'Tick this box to continue.'
          : e.tagName === 'SELECT'
            ? 'Choose an option.'
            : 'Fill in this field.',
      )
    : v.typeMismatch
      ? t('Enter a full email address, for example name@example.org.')
      : v.tooShort
        ? t('Use at least {0} characters.', [e.minLength])
        : v.tooLong
          ? t('Use at most {0} characters.', [e.maxLength])
          : v.rangeUnderflow
            ? t('Enter {0} or more.', [e.min])
            : v.rangeOverflow
              ? t('Enter {0} or less.', [e.max])
              : v.patternMismatch && e.title
                ? e.title
                : t('Check this value.');
};
const isField = (x: EventTarget | null): x is HTMLInputElement =>
  x instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(x.tagName);
export function startValidation() {
  document.addEventListener(
    'invalid',
    e => {
      const f = e.target;
      if (!isField(f)) return;
      f.setCustomValidity('');
      if (!f.validity.valid) f.setCustomValidity(say(f));
      f.setAttribute('aria-invalid', 'true');
    },
    true,
  );
  const clear = (e: Event) => {
    const f = e.target;
    if (!isField(f)) return;
    f.setCustomValidity('');
    if (f.hasAttribute('aria-invalid')) f.setAttribute('aria-invalid', String(!f.validity.valid));
  };
  document.addEventListener('focusin', e => {
    const f = e.target;
    if (isField(f) && f.required && !f.hasAttribute('aria-invalid')) f.setAttribute('aria-invalid', 'false');
  }); // Firefox and Safari call an untouched required field invalid
  document.addEventListener('input', clear, true);
  document.addEventListener('change', clear, true);
}
