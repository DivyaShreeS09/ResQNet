import React, { useState } from 'react';
import { FileSearch, LockKeyhole, MapPin } from 'lucide-react';
import { nice, t } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { DEMO_ROLES, DEMO_ROLE_KEYS, type DemoRole } from '../../shared/demo';
import { Logo } from '../../components/Chrome';
import { field, primary, useAction } from '../../components/ui';

/** Lets staff choose the name colleagues see on incidents. */
export function AccountPanel() {
  const { me, refresh } = useAuth();
  const [name, setName] = useState(me?.displayName ?? '');
  const a = useAction(refresh);
  return (
    <form
      className="panel max-w-xl space-y-4 p-6 text-sm"
      onSubmit={e => {
        e.preventDefault();
        void a.run(() => api('/me', { method: 'PATCH', body: { displayName: name } }), t('Saved.'));
      }}
    >
      <h2 className="sr-only">{t('Account')}</h2>
      <p>{t('Signed in as {0}.', [me?.email ?? me?.displayName ?? t('a temporary account')])}</p>
      <p>
        {me?.assignments.length
          ? t('Roles: {0}.', [me.assignments.map(x => nice(x.roleKey)).join(', ')])
          : t('Citizen account. Official roles are given by administrators after an identity check.')}
      </p>
      <label className="block">
        {t('Name colleagues see')}
        <input
          required
          maxLength={80}
          className={field}
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </label>
      <button disabled={a.busy} className={primary}>
        {t('Save')}
      </button>
      {a.note}
    </form>
  );
}

/** Public demonstration: each visitor gets a temporary account of their own, without a password or any personal detail. */
function TryRole() {
  const { tryRole } = useAuth();
  const [role, setRole] = useState<DemoRole>('state');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(await tryRole(role));
    setBusy(false);
  }
  return (
    <form onSubmit={start} className="space-y-4 self-center p-6 sm:p-10" aria-labelledby="tr-h">
      <Logo kind="emblem" className="h-14 w-14 lg:hidden!" />
      <h2 id="tr-h" className="text-2xl font-semibold">
        {t('Try a practice role')}
      </h2>
      <p className="text-sm text-text-muted">
        {t(
          'No name, email or password. You get a temporary account for four hours. All areas, people and incidents are made up, other visitors can see what you write, and everything is cleared regularly.',
        )}
      </p>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-2 font-semibold">{t('Role')}</legend>
        {DEMO_ROLE_KEYS.map(key => (
          <label
            key={key}
            className="flex cursor-pointer gap-3 border border-op-border p-3 has-checked:border-brand"
          >
            <input
              type="radio"
              name="role"
              className="mt-1"
              checked={role === key}
              onChange={() => setRole(key)}
            />
            <span>
              <b>{t(DEMO_ROLES[key].name)}</b>
              <br />
              {t(DEMO_ROLES[key].about)}
            </span>
          </label>
        ))}
      </fieldset>
      <button disabled={busy} className={`${primary} w-full`}>
        {busy ? t('Opening…') : t('Open the workspace')}
      </button>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </form>
  );
}

export default function AuthPanel() {
  const { signIn, signUp, recover, config, configError, sessionExpired } = useAuth();
  const [mode, setMode] = useState<'in' | 'up' | 'recover'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!config)
    return (
      <p role="status" className="max-w-md p-3 text-sm">
        {configError ? t('The server cannot be reached. Try again in a minute.') : t('Starting…')}
      </p>
    );
  if (!config.auth.enabled)
    return (
      <p role="alert" className="max-w-md border border-op-border p-3 text-sm">
        {t(
          'Sign-in is not configured on this deployment (no identity provider connected). Public information and reporting still work without an account.',
        )}
      </p>
    );
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const err =
      mode === 'in'
        ? await signIn(email, pw)
        : mode === 'up'
          ? await signUp(email, pw)
          : await recover(email);
    setMsg(
      err ??
        (mode === 'up'
          ? t(
              'Check your email to confirm your address. New accounts have citizen access only; official roles are assigned by administrators after independent verification.',
            )
          : mode === 'recover'
            ? t('If that address has an account, a reset link has been sent.')
            : null),
    );
  }
  return (
    <div className="panel mx-auto grid max-w-5xl overflow-hidden lg:mt-6 lg:grid-cols-[1.1fr_1fr]">
      <div className="auth-scene relative isolate hidden min-h-[34rem] flex-col justify-end p-9 lg:flex">
        <Logo kind="logo" className="w-60" />
        <ul className="mt-8 space-y-3 text-sm">
          {(
            [
              [LockKeyhole, t('You see only the areas your verified role allows.')],
              [FileSearch, t('Every change is kept with your name and the time.')],
              [MapPin, t('The map, relief centres and reporting need no account.')],
            ] as const
          ).map(([I, x]) => (
            <li key={x} className="flex gap-3">
              <I size={18} aria-hidden className="mt-0.5 shrink-0 text-gold" />
              {x}
            </li>
          ))}
        </ul>
      </div>
      {config?.demo ? (
        <TryRole />
      ) : (
        <form onSubmit={go} className="space-y-4 self-center p-6 sm:p-10" aria-labelledby="au-h">
          <Logo kind="emblem" className="h-14 w-14 lg:hidden!" />
          <h2 id="au-h" className="text-2xl font-semibold">
            {mode === 'in' ? t('Sign in') : mode === 'up' ? t('Create citizen account') : t('Reset password')}
          </h2>
          {sessionExpired && (
            <p role="alert" className="border border-warning/40 p-2 text-sm">
              {t('Your session expired. Please sign in again.')}
            </p>
          )}
          <label className="block text-sm">
            {t('Email')}
            <input
              type="email"
              required
              autoComplete="email"
              className={field}
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </label>
          {mode !== 'recover' && (
            <label className="block text-sm">
              {t('Password')}
              <input
                type="password"
                required
                minLength={10}
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                className={field}
                value={pw}
                onChange={e => setPw(e.target.value)}
              />
            </label>
          )}
          <button className={`${primary} w-full`}>
            {mode === 'in' ? t('Sign in') : mode === 'up' ? t('Create account') : t('Send reset link')}
          </button>
          {msg && (
            <p role="status" className="text-sm">
              {msg}
            </p>
          )}
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm underline">
            <button type="button" onClick={() => setMode('in')}>
              {t('I already have an account')}
            </button>
            <>
              <button type="button" onClick={() => setMode('up')}>
                {t('Create an account')}
              </button>
              <button type="button" onClick={() => setMode('recover')}>
                {t('Forgot password?')}
              </button>
            </>
          </div>
        </form>
      )}
    </div>
  );
}
