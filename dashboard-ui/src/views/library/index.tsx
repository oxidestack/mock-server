// Library: moving mocks and traffic in and out of the server. Import (the same form as Mocks), Export in every format
// the server writes, LLM cassettes, WASM modules and gRPC descriptors, each a tab; the tab is in the hash
// (`#/library?tab=wasm`) so a link opens it.
import { createSignal, For, lazy, Match, Suspense, Switch } from 'solid-js';
import { loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { query } from '../../shell/router.ts';
import { Cassettes } from './Cassettes.tsx';
import { Descriptors } from './Descriptors.tsx';
import { Export } from './Export.tsx';
import { Wasm } from './Wasm.tsx';
import './library.css';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ImportForm = lazy(() => import('../../tools/import/index.tsx').then((m) => ({ default: m.ImportForm })));

const TABS = ['import', 'export', 'cassettes', 'wasm', 'grpc'] as const;
type Tab = (typeof TABS)[number];

export default function Library() {
  const feed = useFeed();
  const asked = query().get('tab');
  const [tab, setTab] = createSignal<Tab>((TABS as readonly string[]).includes(asked ?? '') ? (asked as Tab) : 'import');
  return (
    <section class="page library">
      <h1>{t('view.library.title')}</h1>
      <div class="tabs" role="tablist">
        <For each={TABS}>
          {(id) => (
            <button type="button" role="tab" class="tab" aria-selected={tab() === id} onClick={() => setTab(id)}>
              {t(`lib.tab.${id}`)}
            </button>
          )}
        </For>
      </div>
      <div role="tabpanel" aria-label={t(`lib.tab.${tab()}`)}>
        <Switch>
          <Match when={tab() === 'import'}>
            <Suspense fallback={<p class="muted">{t('lib.loading')}</p>}>
              <ImportForm base={feed.base} />
            </Suspense>
          </Match>
          <Match when={tab() === 'export'}>
            <Export base={feed.base} />
          </Match>
          <Match when={tab() === 'cassettes'}>
            <Cassettes base={feed.base} />
          </Match>
          <Match when={tab() === 'wasm'}>
            <Wasm base={feed.base} />
          </Match>
          <Match when={tab() === 'grpc'}>
            <Descriptors base={feed.base} />
          </Match>
        </Switch>
      </div>
    </section>
  );
}
