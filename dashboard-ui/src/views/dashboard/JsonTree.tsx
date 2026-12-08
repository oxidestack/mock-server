// JSON as a tree: objects and arrays fold, the first two levels open, a long list shows its first rows and a button for
// more; a copy button gives the whole value as text.
import { createSignal, For, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { copy, pretty } from './copy.ts';

const PAGE = 100;

function isContainer(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function Node(props: { name: string | undefined; value: unknown; depth: number }) {
  const [shown, setShown] = createSignal(PAGE);
  const entries = () => (isContainer(props.value) ? Object.entries(props.value) : []);
  const label = () => (props.name === undefined ? null : <span class="tree-key">{props.name}: </span>);
  return (
    <Show
      when={isContainer(props.value) && props.value}
      fallback={
        <div class="tree-leaf" role="treeitem">
          {label()}
          <span class={`tree-${props.value === null ? 'null' : typeof props.value}`}>{JSON.stringify(props.value)}</span>
        </div>
      }
    >
      {(container) => (
        <details class="tree-node" open={props.depth < 2}>
          <summary role="treeitem">
            {label()}
            <span class="muted">{Array.isArray(container()) ? `[${entries().length}]` : `{${entries().length}}`}</span>
          </summary>
          <div class="tree-children" role="group">
            <For each={entries().slice(0, shown())}>{([name, child]) => <Node name={name} value={child} depth={props.depth + 1} />}</For>
            <Show when={entries().length > shown()}>
              <button type="button" class="button" onClick={() => setShown((n) => n + PAGE)}>
                {t('live.tree.more', { count: entries().length - shown() })}
              </button>
            </Show>
          </div>
        </details>
      )}
    </Show>
  );
}

export function JsonTree(props: { value: unknown; label?: string }) {
  return (
    <div class="json-tree">
      <div class="json-tree-bar">
        <button type="button" class="chip chip-button" onClick={() => copy(pretty(props.value))}>
          {t('live.tree.copy')}
        </button>
      </div>
      <div role="tree" aria-label={props.label ?? t('live.tree.label')}>
        <Node name={undefined} value={props.value} depth={0} />
      </div>
    </div>
  );
}
