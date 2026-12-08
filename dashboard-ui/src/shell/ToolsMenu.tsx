// The Tools menu in the bar: tools that belong to no view, each a dialog in a chunk of its own
// (`src/tools/<id>/index.tsx`, a default export taking the server's base and `onClose`), loaded when first opened.
// The three importers share one dialog, told which format to start with, and the three identity providers another.
import { type Component, createSignal, For, lazy, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { t } from '../i18n/index.ts';
import { Menu } from '../kit/Menu.tsx';

export interface ToolProps {
  base: string;
  onClose: () => void;
  /** for the importers: the format to start with; for the identity providers: the provider */
  format?: string | undefined;
}

const TOOLS = ['clock', 'unmatched', 'playground', 'import-openapi', 'import-wsdl', 'import-graphql', 'pact', 'asyncapi', 'oidc', 'saml', 'scim', 'crud', 'files', 'diff', 'baseline'] as const;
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
  unmatched: () => load('unmatched'),
  playground: () => load('playground'),
  pact: () => load('pact'),
  asyncapi: () => load('asyncapi'),
  oidc: () => load('provider'),
  saml: () => load('provider'),
  scim: () => load('provider'),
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

/** What a tool's dialog starts on: the importer's format, the identity provider. */
const startOf = (id: ToolId): string | undefined => (id.startsWith('import-') ? id.slice('import-'.length) : id === 'oidc' || id === 'saml' || id === 'scim' ? id : undefined);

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
        {(id) => <Dynamic component={componentOf(id)} base={props.base} format={startOf(id)} onClose={() => setOpen(undefined)} />}
      </Show>
    </>
  );
}
