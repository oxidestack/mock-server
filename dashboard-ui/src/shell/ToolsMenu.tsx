// The Tools menu in the bar: tools that belong to no view, each a dialog in a chunk of its own
// (`src/tools/<id>/index.tsx`, a default export taking the server's base and `onClose`), loaded when first opened.
// The three importers share one dialog, told which format to start with.
import { type Component, createSignal, For, lazy, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { t } from '../i18n/index.ts';
import { Menu } from '../kit/Menu.tsx';

export interface ToolProps {
  base: string;
  onClose: () => void;
  /** for the importers: the format to start with */
  format?: string | undefined;
}

const TOOLS = ['clock', 'import-openapi', 'import-wsdl', 'import-graphql', 'crud', 'files', 'diff', 'baseline'] as const;
type ToolId = (typeof TOOLS)[number];

const modules = import.meta.glob<{ default: Component<ToolProps> }>('../tools/*/index.tsx');
const load = (dir: string) => lazy(modules[`../tools/${dir}/index.tsx`]!);
const COMPONENTS: Readonly<Record<ToolId, () => Component<ToolProps>>> = {
  clock: () => load('clock'),
  'import-openapi': () => load('importer'),
  'import-wsdl': () => load('importer'),
  'import-graphql': () => load('importer'),
  crud: () => load('crud'),
  files: () => load('files'),
  diff: () => load('diff'),
  baseline: () => load('baseline'),
};
const loaded = new Map<ToolId, Component<ToolProps>>();
const componentOf = (id: ToolId) => {
  let c = loaded.get(id);
  if (c === undefined) {
    c = COMPONENTS[id]();
    loaded.set(id, c);
  }
  return c;
};

export function ToolsMenu(props: { base: string }) {
  const [open, setOpen] = createSignal<ToolId | undefined>();
  return (
    <>
      <Menu label={t('shell.tools.label')} class="menu-button">
        <For each={TOOLS}>
          {(id) => (
            <button type="button" role="menuitem" class="menu-item" onClick={() => setOpen(id)}>
              <span class="menu-item-title">{t(`shell.tools.${id}`)}</span>
              <span class="menu-item-note">{t(`shell.tools.${id}.note`)}</span>
            </button>
          )}
        </For>
      </Menu>
      <Show when={open()} keyed>
        {(id) => <Dynamic component={componentOf(id)} base={props.base} format={id.startsWith('import-') ? id.slice('import-'.length) : undefined} onClose={() => setOpen(undefined)} />}
      </Show>
    </>
  );
}
