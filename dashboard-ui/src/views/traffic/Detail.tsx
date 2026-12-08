// The selected request in Traffic: a summary (with an LLM call's provider, model and tokens), the timing waterfall,
// tabs by kind (request, response and raw JSON for every row; the conversation and the SSE events for an LLM call;
// the JSON-RPC exchange for MCP), and the actions on it.
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { CostChip, ScriptedTurns } from '../../kit/Llm.tsx';
import { rowCost } from '../../lib/llmCost.ts';
import { storedConversations } from '../../lib/llm.ts';
import { conversationAt } from '../../lib/scripted.ts';
import { conversation, mcpExchange, sseEvents } from '../../lib/trafficDetail.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { bodyText, entries, isSecretHeader, MASK, masked, prettyBody, segments, type TrafficRow } from '../../lib/traffic.ts';

type Json = Record<string, unknown>;
type Tab = 'request' | 'response' | 'conversation' | 'scripted' | 'events' | 'mcp' | 'raw';

function Pairs(props: { title: string; value: unknown }) {
  const list = () => entries(props.value);
  return (
    <Show when={list().length > 0}>
      <h3 class="traffic-subtitle">{props.title}</h3>
      <table class="table traffic-pairs">
        <tbody>
          <For each={list()}>
            {([name, value]) => (
              <tr>
                <th scope="row">{name}</th>
                <td>{isSecretHeader(name) ? MASK : value}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </Show>
  );
}

function Body(props: { body: unknown; truncatedBy: number | undefined; onLoad: (() => void) | undefined }) {
  const raw = () => bodyText(props.body);
  const binary = () => typeof props.body === 'object' && props.body !== null && typeof (props.body as Json).base64Bytes === 'string';
  return (
    <Show when={raw() !== ''} fallback={<p class="muted">{t('traffic.detail.noBody')}</p>}>
      <h3 class="traffic-subtitle">{t('traffic.detail.body')}</h3>
      <Show when={binary()}>
        <p class="muted">{t('traffic.detail.decoded')}</p>
      </Show>
      <Show when={props.truncatedBy !== undefined}>
        <p class="banner banner-warn" role="status">
          {t('traffic.detail.truncated', { length: props.truncatedBy ?? 0 })}{' '}
          <Show when={props.onLoad}>
            {(load) => (
              <button type="button" class="link-button" onClick={() => load()()}>
                {t('traffic.detail.loadWhole')}
              </button>
            )}
          </Show>
        </p>
      </Show>
      <pre class="part-json">{prettyBody(raw())}</pre>
    </Show>
  );
}

function Waterfall(props: { row: TrafficRow }) {
  const bars = createMemo(() => (props.row.timing === undefined ? [] : segments(props.row.timing)));
  const longest = () => Math.max(1, ...bars().map((b) => b.ms), props.row.timing?.total ?? 0);
  return (
    <Show when={bars().length > 0}>
      <section class="traffic-waterfall" aria-label={t('traffic.timing.label')}>
        <h3 class="traffic-subtitle">{t('traffic.timing.title', { ms: props.row.timing?.total ?? 0 })}</h3>
        <For each={bars()}>
          {(bar) => (
            <div class="traffic-bar-row">
              <span class="traffic-bar-name">{t(`traffic.timing.${bar.name}`)}</span>
              <span class={`traffic-bar traffic-bar-${bar.name}`} style={{ width: `${Math.max(1, (bar.ms / longest()) * 100)}%` }} />
              <span class="traffic-bar-ms">{t('traffic.ms', { ms: bar.ms })}</span>
            </div>
          )}
        </For>
      </section>
    </Show>
  );
}

export interface DetailProps {
  row: TrafficRow;
  /** whole bodies loaded for this row, over what the feed carried */
  whole: { request?: Json; response?: Json } | undefined;
  load: (part: 'request' | 'response') => void;
  actions: JSX.Element;
}

export function Detail(props: DetailProps) {
  const request = () => props.whole?.request ?? props.row.request;
  const response = () => props.whole?.response ?? props.row.response;
  const llm = () => props.row.kind !== 'http' && props.row.kind !== 'mcp';
  const turns = createMemo(() => (llm() ? conversation(request(), response()) : []));
  const feed = useFeed();
  // the conversation mock this call went to, read from the active expectations
  const scripted = createMemo(() => (llm() ? conversationAt(storedConversations(feed.data().activeExpectations.map((row) => row.value)), props.row.path) : undefined));
  const events = createMemo(() => sseEvents(response()));
  const mcp = createMemo(() => (props.row.kind === 'mcp' ? mcpExchange(request(), response()) : undefined));
  const tabs = createMemo<Tab[]>(() => [
    'request',
    'response',
    ...(turns().length > 0 ? (['conversation'] as Tab[]) : []),
    ...(scripted() !== undefined ? (['scripted'] as Tab[]) : []),
    ...(events().length > 0 ? (['events'] as Tab[]) : []),
    ...(mcp() !== undefined ? (['mcp'] as Tab[]) : []),
    'raw',
  ]);
  const [tab, setTab] = createSignal<Tab>(llm() ? 'conversation' : 'request');
  const shown = () => (tabs().includes(tab()) ? tab() : 'request');
  const truncatedBy = (part: 'request' | 'response') => (props.whole?.[part] === undefined ? props.row.truncated[part]?.originalLength : undefined);
  const loader = (part: 'request' | 'response') => (props.row.truncated[part]?.loadable ? () => props.load(part) : undefined);

  return (
    <div class="traffic-detail-body">
      <header class="traffic-summary">
        <span class="method">{props.row.method}</span>
        <span class="path">{props.row.path}</span>
        <Show when={props.row.status !== undefined}>
          <span class={`status status-${String(props.row.status).charAt(0)}xx`}>{props.row.status}</span>
        </Show>
        <Show when={props.row.host}>
          <span class="muted">{props.row.host}</span>
        </Show>
        <Show when={props.row.forwarded}>
          <span class="chip">{t('traffic.forwarded')}</span>
        </Show>
      </header>
      <Show when={llm()}>
        <p class="traffic-usage">
          <span class="chip chip-llm">{t(`traffic.kind.${props.row.kind}`)}</span>
          <Show when={props.row.model}>
            <span class="chip">{props.row.model}</span>
          </Show>
          <Show when={props.row.tokens}>
            {(tokens) => <span>{t('traffic.tokens', { input: tokens().input ?? 0, output: tokens().output ?? 0, total: tokens().total ?? 0 })}</span>}
          </Show>
          <CostChip usd={rowCost(props.row)} />
        </p>
      </Show>
      <div class="detail-actions">{props.actions}</div>
      <Waterfall row={props.row} />
      <div class="tabs" role="tablist" aria-label={t('traffic.detail.tabs')}>
        <For each={tabs()}>
          {(name) => (
            <button type="button" role="tab" class="tab" aria-selected={shown() === name} onClick={() => setTab(name)}>
              {t(`traffic.tab.${name}`)}
            </button>
          )}
        </For>
      </div>
      <div role="tabpanel" class="traffic-tabpanel">
        <Show when={shown() === 'request'}>
          <Pairs title={t('traffic.detail.query')} value={request().queryStringParameters} />
          <Pairs title={t('traffic.detail.headers')} value={request().headers} />
          <Pairs title={t('traffic.detail.cookies')} value={request().cookies} />
          <Body body={request().body} truncatedBy={truncatedBy('request')} onLoad={loader('request')} />
        </Show>
        <Show when={shown() === 'response'}>
          <Show when={response()} fallback={<p class="muted">{t('traffic.detail.noResponse')}</p>}>
            {(r) => (
              <>
                <Pairs title={t('traffic.detail.headers')} value={r().headers} />
                <Pairs title={t('traffic.detail.cookies')} value={r().cookies} />
                <Body body={r().body} truncatedBy={truncatedBy('response')} onLoad={loader('response')} />
              </>
            )}
          </Show>
        </Show>
        <Show when={shown() === 'conversation'}>
          <ol class="traffic-turns">
            <For each={turns()}>
              {(turn) => (
                <li class={`traffic-turn traffic-turn-${turn.role}`}>
                  <span class="chip">{turn.role}</span>
                  <Show when={turn.tool}>
                    <span class="chip">{turn.tool}</span>
                  </Show>
                  <pre class="part-text">{turn.text}</pre>
                </li>
              )}
            </For>
          </ol>
        </Show>
        <Show when={shown() === 'scripted'}>
          <ScriptedTurns conversation={scripted()} />
        </Show>
        <Show when={shown() === 'events'}>
          <ol class="traffic-events">
            <For each={events()}>
              {(event) => (
                <li>
                  <Show when={event.event}>
                    <span class="chip">{event.event}</span>
                  </Show>
                  <code>{event.data}</code>
                </li>
              )}
            </For>
          </ol>
        </Show>
        <Show when={shown() === 'mcp' && mcp()}>
          {(exchange) => (
            <dl class="facts">
              <dt>{t('traffic.mcp.method')}</dt>
              <dd>
                <code>{exchange().method}</code>
              </dd>
              <Show when={exchange().tool}>
                <dt>{t('traffic.mcp.tool')}</dt>
                <dd>
                  <code>{exchange().tool}</code>
                </dd>
              </Show>
              <dt>{t('traffic.mcp.params')}</dt>
              <dd>
                <pre class="part-json">{JSON.stringify(exchange().params ?? null, null, 2)}</pre>
              </dd>
              <dt>{exchange().error === undefined ? t('traffic.mcp.result') : t('traffic.mcp.error')}</dt>
              <dd>
                <pre class="part-json">{JSON.stringify(exchange().error ?? exchange().result ?? null, null, 2)}</pre>
              </dd>
            </dl>
          )}
        </Show>
        <Show when={shown() === 'raw'}>
          <pre class="part-json">{JSON.stringify({ httpRequest: masked(request()), ...(response() === undefined ? {} : { httpResponse: masked(response()!) }) }, null, 2)}</pre>
        </Show>
      </div>
    </div>
  );
}
