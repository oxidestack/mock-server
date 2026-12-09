// The app bar: the product's name, the six navigation groups (one menu below 1100 px of width), and the shell's
// controls; under it, one line saying what the current view does.
import { For } from 'solid-js';
import { t } from '../i18n/index.ts';
import { Icon } from '../kit/Icon.tsx';
import { Menu } from '../kit/Menu.tsx';
import { GROUP_IDS, GROUPS, groupsOf, type ViewId } from '../lib/views.ts';
import { LanguagePicker } from './LanguagePicker.tsx';
import { view, viewHref } from './router.ts';
import { setShortcutsOpen } from './shortcuts.ts';
import { setTheme, theme } from './theme.ts';

/** The product's name: never translated. */
const PRODUCT = 'MockServer';

function ViewLink(props: { id: ViewId }) {
  return (
    <a role="menuitem" class="menu-item" href={viewHref(props.id)} aria-current={view() === props.id ? 'page' : undefined}>
      <span class="menu-item-title">{t(`view.${props.id}.title`)}</span>
      <span class="menu-item-note">{t(`view.${props.id}.description`)}</span>
    </a>
  );
}

function ThemeMenu() {
  const choices = ['dark', 'light', 'system'] as const;
  return (
    <Menu class="icon-button" ariaLabel={t('shell.theme.label')} label={<Icon name="sun" />}>
      <For each={choices}>
        {(choice) => (
          <button
            type="button"
            role="menuitemradio"
            class="menu-item"
            aria-checked={theme() === choice}
            onClick={() => setTheme(choice)}
          >
            {t(`shell.theme.${choice}`)}
          </button>
        )}
      </For>
    </Menu>
  );
}

export function AppBar(props: { controls?: import('solid-js').JSX.Element }) {
  return (
    <>
      <header class="bar">
        <a class="product" href={viewHref('get-started')}>
          {PRODUCT}
        </a>
        <nav class="nav-groups" aria-label={t('shell.nav.label')}>
          <For each={GROUP_IDS}>
            {(group) => (
              <Menu
                label={
                  <>
                    {t(`shell.group.${group}`)}
                    <Icon name="chevron" />
                  </>
                }
                current={groupsOf(view()).includes(group)}
              >
                <For each={GROUPS[group]}>{(id) => <ViewLink id={id} />}</For>
              </Menu>
            )}
          </For>
        </nav>
        <nav class="nav-compact" aria-label={t('shell.nav.label')}>
          <Menu class="icon-button" ariaLabel={t('shell.nav.menu')} label={<Icon name="menu" />}>
            <For each={GROUP_IDS}>
              {(group) => (
                <div class="menu-section" role="group" aria-label={t(`shell.group.${group}`)}>
                  <div class="menu-heading">{t(`shell.group.${group}`)}</div>
                  <For each={GROUPS[group]}>{(id) => <ViewLink id={id} />}</For>
                </div>
              )}
            </For>
          </Menu>
        </nav>
        <span class="bar-end">
          {props.controls}
          <ThemeMenu />
          <button
            type="button"
            class="icon-button"
            aria-label={t('shell.shortcuts.open')}
            title={t('shell.shortcuts.open')}
            onClick={() => setShortcutsOpen(true)}
          >
            <Icon name="keyboard" />
          </button>
          <LanguagePicker />
        </span>
      </header>
    </>
  );
}

/** The current view's one-line description; below the workspace tabs, so its height never moves them. */
export function ViewDescription() {
  return <p class="view-description">{t(`view.${view()}.description`)}</p>;
}
