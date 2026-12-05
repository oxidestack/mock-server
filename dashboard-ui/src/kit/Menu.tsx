import { createSignal, createUniqueId, type JSX, Show } from 'solid-js';

export interface MenuProps {
  /** The button's content */
  label: JSX.Element;
  /** The button's accessible name when its content is an icon */
  ariaLabel?: string;
  class?: string;
  current?: boolean;
  children: JSX.Element;
}

/**
 * A dropdown over the Popover API: the button toggles it, a click outside or Escape closes it, and it opens under the
 * button (kept inside the window). Items are `<button role="menuitem">` or links; choosing one closes the menu.
 * The items are created when the menu first opens, not with the page: the bar holds eight menus and two lists of
 * every view, and drawing them all would delay the first render for nothing.
 */
export function Menu(props: MenuProps) {
  const id = createUniqueId();
  let button: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;
  const [opened, setOpened] = createSignal(false);
  const place = () => {
    if (button === undefined || panel === undefined) return;
    const anchor = button.getBoundingClientRect();
    const width = panel.offsetWidth;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
    panel.style.left = `${left}px`;
    panel.style.top = `${anchor.bottom + 4}px`;
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        class={props.class ?? 'menu-button'}
        classList={{ current: props.current === true }}
        popovertarget={id}
        aria-haspopup="menu"
        aria-label={props.ariaLabel}
      >
        {props.label}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="menu"
        class="menu"
        on:beforetoggle={(event: Event) => {
          if ((event as ToggleEvent).newState === 'open') setOpened(true);
        }}
        on:toggle={(event: Event) => {
          if ((event as ToggleEvent).newState === 'open') {
            place();
            panel?.querySelector<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')?.focus();
          }
        }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('[role="menuitem"],[role="menuitemradio"]')) panel?.hidePopover();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const items = [...(panel?.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]') ?? [])];
          const at = items.indexOf(document.activeElement as HTMLElement);
          const step = event.key === 'ArrowDown' ? 1 : -1;
          items[(at + step + items.length) % items.length]?.focus();
        }}
      >
        <Show when={opened()}>{props.children}</Show>
      </div>
    </>
  );
}
