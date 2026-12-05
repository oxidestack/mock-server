// Hand-offs into Mocks: another view gives it an expectation to edit (an existing one, by its id) or a draft to refine
// (a new one), then opens it. Mocks takes the hand-off once, on mount or while it is open.
import { createSignal } from 'solid-js';
import { navigate } from './router.ts';

export interface HandOff {
  expectation: Record<string, unknown>;
  /** `edit` updates the expectation with that id; `draft` creates a new one */
  kind: 'edit' | 'draft';
}

const [pending, setPending] = createSignal<HandOff | undefined>();

export { pending as pendingHandOff };

export function handToMocks(handOff: HandOff): void {
  setPending(handOff);
  navigate('composer');
}

/** The hand-off, once. */
export function takeHandOff(): HandOff | undefined {
  const handOff = pending();
  if (handOff !== undefined) setPending(undefined);
  return handOff;
}
