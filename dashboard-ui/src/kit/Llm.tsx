// Pieces of an LLM call shared by Traffic and Trace: the estimated cost and a conversation mock's scripted turns.
import { For, Show } from 'solid-js';
import { t } from '../i18n/index.ts';
import { formatUsd } from '../lib/llmCost.ts';
import { type StoredConversation } from '../lib/llm.ts';
import { waitsFor } from '../lib/scripted.ts';

/** An estimated cost; a lower bound when some calls could not be priced. Nothing when no call was priced. */
export function CostChip(props: { usd: number | undefined; unpriced?: number }) {
  return (
    <Show when={props.usd !== undefined}>
      <span class="chip chip-cost" title={(props.unpriced ?? 0) > 0 ? t('llm.cost.partial', { count: props.unpriced ?? 0 }) : t('llm.cost.title')}>
        {t('llm.cost', { amount: formatUsd(props.usd ?? 0) })}
        {(props.unpriced ?? 0) > 0 ? '+' : ''}
      </span>
    </Show>
  );
}

/** The turns a conversation mock plays, in order, with what each waits for and what it answers. */
export function ScriptedTurns(props: { conversation: StoredConversation | undefined; class?: string }) {
  return (
    <Show when={props.conversation} fallback={<p class="muted">{t('llm.scripted.none')}</p>}>
      {(conv) => (
        <section class={props.class} aria-label={t('llm.scripted.title', { name: conv().scenarioName })}>
          <p class="muted">{t('llm.scripted.title', { name: conv().scenarioName })}</p>
          <Show when={conv().form.turns.length > 0} fallback={<p class="muted">{t('llm.scripted.empty')}</p>}>
            <ol class="scripted-turns">
              <For each={conv().form.turns}>
                {(turn, i) => (
                  <li class="scripted-turn">
                    <span class="chip">{t('llm.scripted.turn', { n: i() + 1 })}</span>
                    <For each={waitsFor(turn)} fallback={<span class="muted">{t('llm.scripted.any')}</span>}>
                      {([name, value]) => (
                        <span class="chip">
                          {name}: <code>{value}</code>
                        </span>
                      )}
                    </For>
                    <Show when={turn.streaming}>
                      <span class="chip">{t('llm.scripted.streaming')}</span>
                    </Show>
                    <Show when={turn.stopReason !== ''}>
                      <span class="chip">{t('llm.scripted.stop', { reason: turn.stopReason })}</span>
                    </Show>
                    <Show when={turn.errorStatus !== ''}>
                      <span class="chip chip-bad">
                        {t('llm.scripted.fault', { status: turn.errorStatus })}
                        {turn.errorProbability === '' ? '' : ` (${turn.errorProbability})`}
                      </span>
                    </Show>
                    <Show when={turn.text !== ''}>
                      <pre class="part-text">{turn.text}</pre>
                    </Show>
                    <Show when={turn.toolCalls !== ''}>
                      <pre class="part-json" aria-label={t('llm.scripted.toolCalls')}>
                        {turn.toolCalls}
                      </pre>
                    </Show>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </section>
      )}
    </Show>
  );
}
