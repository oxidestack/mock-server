// The analytics sender, loaded only when the server turns analytics on with an endpoint and a key: a few hundred
// bytes per event to the PostHog-compatible capture endpoint, no cookies, a random id that lasts for this page.
import { captureBody } from '../../lib/analytics.ts';

const distinctId = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);

export function send(target: { endpoint: string; key: string }, event: string, properties: Record<string, string>): void {
  void fetch(`${target.endpoint}/capture/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: captureBody(target.key, distinctId, event, properties),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => {
    // analytics never disturbs the dashboard
  });
}
