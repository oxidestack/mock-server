// Pact in the Tools menu: the path that writes the server's mocks as a contract, and the answer of the check that the
// mocks serve a contract's interactions (`PUT /mockserver/pact/verify`: 202 all verified, 406 some not, 400 not a contract).
import { isRecord } from './storage.ts';

/** `PUT` this to get the active mocks as a Pact contract between the consumer and the provider (each defaults on the server). */
export function pactExportPath(consumer: string, provider: string): string {
  const query = new URLSearchParams();
  if (consumer.trim() !== '') query.set('consumer', consumer.trim());
  if (provider.trim() !== '') query.set('provider', provider.trim());
  const rest = query.toString();
  return rest === '' ? 'pact' : `pact?${rest}`;
}

export interface PactInteraction {
  description: string;
  verified: boolean;
  reason: string | undefined;
}

export type PactVerdict =
  | { kind: 'result'; verified: boolean; interactions: PactInteraction[] }
  | { kind: 'error'; message: string };

export function readPactVerdict(status: number, text: string): PactVerdict {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (isRecord(body) && Array.isArray(body.interactions) && typeof body.verified === 'boolean') {
    return {
      kind: 'result',
      verified: body.verified,
      interactions: body.interactions.filter(isRecord).map((i) => ({
        description: typeof i.description === 'string' ? i.description : '',
        verified: i.verified === true,
        reason: typeof i.reason === 'string' ? i.reason : undefined,
      })),
    };
  }
  const message = isRecord(body) && typeof body.error === 'string' ? body.error : text.trim() || `HTTP ${status}`;
  return { kind: 'error', message };
}
