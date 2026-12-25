import type {
  NotificationProvider,
  ProviderRegistry,
  Channel,
} from '../../src/backend/services/notifications';
import { defaultProviders } from '../../src/backend/services/notifications';

/** Test-only stand-ins. They never open a network connection. */
export function providers(over: Partial<Record<Channel, 'fail' | 'accept'>>): ProviderRegistry {
  const base = defaultProviders(() => {});
  for (const [ch, mode] of Object.entries(over) as [Channel, 'fail' | 'accept'][]) {
    const p: NotificationProvider = {
      name: `test-${mode}`,
      channel: ch,
      submit: async () =>
        mode === 'fail'
          ? { state: 'failed', reason: 'simulated_provider_error' }
          : { state: 'provider_accepted', providerRef: 'test-ref' },
    };
    base[ch] = p;
  }
  return base;
}
