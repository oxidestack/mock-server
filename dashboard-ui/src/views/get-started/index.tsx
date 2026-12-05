// Get Started: what the server does and where to begin. A note when the server already holds expectations or recorded
// requests (it never moves on by itself), six areas each with a way in, the OpenAPI import in place, then the docs and
// the other views. In a narrow panel (an IDE's side panel) the areas become a list of links.
import { createSignal, For, lazy, Show } from 'solid-js';
import { language, loadMessages, t } from '../../i18n/index.ts';
import type { Messages } from '../../lib/i18n/catalogue.ts';
import type { ViewId } from '../../lib/views.ts';
import { useFeed } from '../../shell/feedContext.ts';
import { navigate, viewHref } from '../../shell/router.ts';

await loadMessages(import.meta.glob<Messages>('./i18n/*.json', { import: 'default' }));

const ImportDialog = lazy(() => import('../../tools/import/index.tsx'));

interface Area {
  id: string;
  view: ViewId;
}
const AREAS: readonly Area[] = [
  { id: 'mocking', view: 'composer' },
  { id: 'proxy', view: 'traffic' },
  { id: 'breakpoints', view: 'breakpoints' },
  { id: 'chaos', view: 'chaos' },
  { id: 'performance', view: 'performance' },
  { id: 'optimise', view: 'optimise' },
];
const MORE: readonly ViewId[] = ['dashboard', 'library', 'verification', 'drift', 'async', 'metrics'];
const DOCS = 'https://oxidestack.github.io/mock-server/';

/** The docs in the dashboard's language: English at the root, the others under their directory. */
function docsUrl(): string {
  const lang = language();
  return lang === 'en' || lang === 'en-XA' ? DOCS : `${DOCS}${lang}/`;
}

export default function GetStarted() {
  const feed = useFeed();
  const [importing, setImporting] = createSignal(false);
  const total = () => {
    const data = feed.data();
    return Math.max(data.activeExpectationsTotal, data.activeExpectations.length);
  };
  const hasState = () => total() > 0 || feed.data().recordedRequests.length > 0;
  return (
    <section class="page get-started">
      <h1>{t('view.get-started.title')}</h1>
      <p class="gs-intro">{t('gs.intro')}</p>
      <Show when={hasState()}>
        <div class="banner" role="status">
          <p>{t('gs.state', { count: total() })}</p>
          <div class="banner-actions">
            <button type="button" class="button" onClick={() => navigate('dashboard')}>
              {t('gs.toLive')}
            </button>
          </div>
        </div>
      </Show>
      <div class="gs-areas">
        <ul class="gs-tiles">
          <For each={AREAS}>
            {(area) => (
              <li class="gs-tile">
                <h2>{t(`gs.area.${area.id}`)}</h2>
                <p>{t(`gs.area.${area.id}.text`)}</p>
                <div class="detail-actions">
                  <button type="button" class="button button-primary" onClick={() => navigate(area.view)}>
                    {t(`gs.area.${area.id}.go`)}
                  </button>
                  <Show when={area.id === 'mocking'}>
                    <button type="button" class="button" onClick={() => setImporting(true)}>
                      {t('gs.importOpenApi')}
                    </button>
                  </Show>
                </div>
              </li>
            )}
          </For>
        </ul>
        <ul class="gs-links">
          <For each={AREAS}>
            {(area) => (
              <li>
                <a href={viewHref(area.view)}>{t(`gs.area.${area.id}`)}</a> <span class="muted">{t(`gs.area.${area.id}.text`)}</span>
              </li>
            )}
          </For>
        </ul>
      </div>
      <h2 class="section-title">{t('gs.more')}</h2>
      <p>
        <a href={docsUrl()} target="_blank" rel="noopener">
          {t('gs.docs')}
        </a>
      </p>
      <ul class="gs-more">
        <For each={MORE}>
          {(view) => (
            <li>
              <a href={viewHref(view)}>{t(`view.${view}.title`)}</a>
            </li>
          )}
        </For>
      </ul>
      <Show when={importing()}>
        <ImportDialog base={feed.base} format="openapi" onClose={() => setImporting(false)} />
      </Show>
    </section>
  );
}
