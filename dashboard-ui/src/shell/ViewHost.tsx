// The view area: one lazy chunk per view (`src/views/<id>/index.tsx`), or the empty page while a view is not built.
// Each view sits in its own error boundary, reset when the view changes: a view that throws, or a chunk that fails to
// load, shows a fallback and the rest of the dashboard stays usable.
import { type Component, ErrorBoundary, lazy, Show, Suspense } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { t } from '../i18n/index.ts';
import type { ViewId } from '../lib/views.ts';
import { view } from './router.ts';

const modules = import.meta.glob<{ default: Component }>('../views/*/index.tsx');
const loaded = new Map<ViewId, Component>();

function componentOf(id: ViewId): Component {
  let component = loaded.get(id);
  if (component === undefined) {
    const load = modules[`../views/${id}/index.tsx`];
    component = load === undefined ? () => <EmptyView id={id} /> : lazy(load);
    loaded.set(id, component);
  }
  return component;
}

/** A view not built yet: its title and what it will do. */
function EmptyView(props: { id: ViewId }) {
  return (
    <section class="page empty-view">
      <h1>{t(`view.${props.id}.title`)}</h1>
      <p>{t(`view.${props.id}.description`)}</p>
      <p class="muted">{t('shell.emptyView')}</p>
    </section>
  );
}

function Failed(props: { error: unknown; reset: () => void }) {
  return (
    <section class="page view-failed" role="alert">
      <h1>{t('shell.failed.title')}</h1>
      <p>{t('shell.failed.body')}</p>
      <details>
        <summary>{t('shell.failed.details')}</summary>
        <pre>{props.error instanceof Error ? props.error.message : String(props.error)}</pre>
      </details>
      <button type="button" class="button" onClick={() => props.reset()}>
        {t('shell.failed.retry')}
      </button>
    </section>
  );
}

export function ViewHost() {
  return (
    <Show when={view()} keyed>
      {(id) => (
        <ErrorBoundary
          fallback={(error, reset) => (
            <Failed
              error={error}
              reset={() => {
                loaded.delete(id); // a chunk that failed to load is fetched again
                reset();
              }}
            />
          )}
        >
          <Suspense fallback={<p class="page muted">{t('shell.loading')}</p>}>
            <Dynamic component={componentOf(id)} />
          </Suspense>
        </ErrorBoundary>
      )}
    </Show>
  );
}
