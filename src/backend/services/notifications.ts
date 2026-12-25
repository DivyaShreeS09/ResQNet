export type Channel = 'in_app' | 'push' | 'sms' | 'cell_broadcast';
export type ProviderState = 'disabled' | 'submitted' | 'provider_accepted' | 'failed';

export interface OutboundNotification {
  id: string;
  channel: Channel;
  title: string;
  body: string;
  areaId: string;
}
export interface ProviderResult {
  state: ProviderState;
  reason?: string;
  providerRef?: string;
}

/**
 * Delivery provider contract. A provider reports what it KNOWS:
 *  - 'provider_accepted' means the provider took the message, NOT that anyone received it.
 *  - 'delivered' is never returned from submit(); it can only be recorded from a later
 *    provider receipt carrying evidence (enforced by a database CHECK).
 */
export interface NotificationProvider {
  name: string;
  channel: Channel;
  submit(n: OutboundNotification): Promise<ProviderResult>;
}

/** Default for every channel that has no approved provider: nothing leaves the system. */
export class DisabledProvider implements NotificationProvider {
  constructor(
    public channel: Channel,
    private why = 'no_authorized_provider_configured',
  ) {}
  name = 'disabled';
  async submit(): Promise<ProviderResult> {
    return { state: 'disabled', reason: this.why };
  }
}

/**
 * Publishes to the in-app feed. This proves the message was PUBLISHED to the feed, not that any
 * user saw it, so the lifecycle stops at 'submitted' and delivery to individuals stays unknown.
 */
export class InAppFeedProvider implements NotificationProvider {
  name = 'in_app_feed';
  channel: Channel = 'in_app';
  constructor(private publish: (n: OutboundNotification) => void) {}
  async submit(n: OutboundNotification): Promise<ProviderResult> {
    try {
      this.publish(n);
      return { state: 'submitted' };
    } catch {
      return { state: 'failed', reason: 'publish_error' };
    }
  }
}

export type ProviderRegistry = Record<Channel, NotificationProvider>;

export function defaultProviders(publish: (n: OutboundNotification) => void): ProviderRegistry {
  return {
    in_app: new InAppFeedProvider(publish),
    push: new DisabledProvider('push'),
    sms: new DisabledProvider('sms', 'sms_requires_authorized_provider_and_approval'),
    cell_broadcast: new DisabledProvider(
      'cell_broadcast',
      'cell_broadcast_requires_authorized_provider_and_approval',
    ),
  };
}
