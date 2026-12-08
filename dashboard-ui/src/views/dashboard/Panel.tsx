// One panel of the live view: a header (title, count, follow, search) over a windowed list of one-line rows, and the
// selected row's details under it. Rows are in console order, newest at the bottom; while following, the list stays
// pinned to the bottom, and a scroll gesture away from it stops following (scrolling back down resumes it).
import { createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { chipCount } from '../../lib/rows.ts';
import { matches, type Facts, type Operator, parseSearch } from '../../lib/search.ts';

export const ROW_HEIGHT = 28;
const OVERSCAN = 8;

export interface PanelProps<T extends { key: string }> {
  id: string;
  title: string;
  rows: () => readonly T[];
  /** the server's total, when it has one (expectations) */
  total?: () => number;
  follows: boolean;
  following: () => boolean;
  setFollowing: (on: boolean) => void;
  operators: readonly Operator[];
  facts: (row: T) => Facts;
  search: () => string;
  setSearch: (text: string) => void;
  summary: (row: T) => JSX.Element;
  detail: (row: T) => JSX.Element;
  empty: () => JSX.Element;
  /** extra buttons in the header */
  actions?: JSX.Element;
  live?: boolean;
  searchRef?: (input: HTMLInputElement) => void;
  /** select mode: a checkbox on each row */
  selection?: {
    on: () => boolean;
    has: (key: string) => boolean;
    toggle: (key: string) => void;
    label: (row: T) => string;
  };
  /** told the rows the search leaves shown, for actions over them (select all) */
  onShown?: (rows: readonly T[]) => void;
  /** a filter beside the search: rows it refuses are not shown (and the count says so) */
  rowFilter?: (row: T) => boolean;
  /** told whether the panel wants its rows held in place: it is scrolled away from the top, or a row is open */
  onHold?: (hold: boolean) => void;
}

export function Panel<T extends { key: string }>(props: PanelProps<T>) {
  const [scrollTop, setScrollTop] = createSignal(0);
  const [height, setHeight] = createSignal(400);
  const [selected, setSelected] = createSignal<string | undefined>();
  let list: HTMLDivElement | undefined;
  let gesture = false;

  const search = createMemo(() => parseSearch(props.search(), props.operators));
  const shown = createMemo(() => {
    const query = search();
    const all = props.rowFilter === undefined ? props.rows() : props.rows().filter(props.rowFilter);
    if (query.words.length === 0 && query.regex === undefined && Object.keys(query.operators).length === 0) return all;
    return all.filter((row) => matches(query, props.facts(row)));
  });
  createEffect(() => props.onHold?.(scrollTop() > 0 || selected() !== undefined));
  createEffect(() => props.onShown?.(shown()));
  const filtered = () => shown().length !== props.rows().length;
  const count = () => {
    const total = props.total?.() ?? props.rows().length;
    return filtered() ? `${chipCount(shown().length)} / ${chipCount(total)}` : chipCount(total);
  };
  const first = () => Math.max(0, Math.floor(scrollTop() / ROW_HEIGHT) - OVERSCAN);
  const last = () => Math.min(shown().length, Math.ceil((scrollTop() + height()) / ROW_HEIGHT) + OVERSCAN);
  const windowed = createMemo(() => shown().slice(first(), last()).map((row, i) => ({ row, index: first() + i })));
  const current = createMemo(() => shown().find((row) => row.key === selected()) ?? props.rows().find((row) => row.key === selected()));

  const atBottom = () => list !== undefined && list.scrollHeight - list.scrollTop - list.clientHeight < ROW_HEIGHT;
  const pin = () => {
    if (list !== undefined) list.scrollTop = list.scrollHeight;
  };
  createEffect(
    on([shown, props.following], () => {
      if (props.follows && props.following()) queueMicrotask(pin);
    }),
  );
  onMount(() => {
    if (list === undefined) return;
    const observer = new ResizeObserver(() => {
      setHeight(list!.clientHeight);
      if (props.follows && props.following()) pin();
    });
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });
  const onScroll = () => {
    if (list === undefined) return;
    setScrollTop(list.scrollTop);
    if (!gesture || !props.follows) return;
    gesture = false;
    props.setFollowing(atBottom());
  };
  const markGesture = () => (gesture = true);
  const select = (key: string) => {
    const next = selected() === key ? undefined : key;
    setSelected(next);
    if (next !== undefined && props.follows) props.setFollowing(false);
  };

  return (
    <section class="panel" aria-labelledby={`panel-${props.id}`}>
      <header class="panel-head">
        <h2 id={`panel-${props.id}`}>{props.title}</h2>
        <span class="chip" title={t('live.count')}>
          {count()}
        </span>
        <Show when={props.follows}>
          <button
            type="button"
            class="chip chip-button"
            aria-pressed={props.following()}
            title={props.following() ? t('live.follow.on') : t('live.follow.off')}
            onClick={() => props.setFollowing(!props.following())}
          >
            {props.following() ? t('live.follow.following') : t('live.follow.paused')}
          </button>
        </Show>
        <span class="panel-actions">{props.actions}</span>
        <input
          type="search"
          class="panel-search"
          ref={props.searchRef}
          aria-label={t('live.search', { panel: props.title })}
          placeholder={t('live.searchPlaceholder')}
          value={props.search()}
          onInput={(event) => props.setSearch(event.currentTarget.value)}
        />
      </header>
      <Show when={search().unsupported.length > 0 || search().badRegex}>
        <p class="panel-note" role="status">
          {search().badRegex ? t('live.badRegex') : t('live.unsupported', { operators: search().unsupported.map((o) => `${o}:`).join(' ') })}
        </p>
      </Show>
      <div
        ref={list}
        class="panel-list"
        role="list"
        aria-live={props.live ? 'polite' : undefined}
        onScroll={onScroll}
        onWheel={markGesture}
        onTouchMove={markGesture}
        onKeyDown={markGesture}
        onPointerDown={markGesture}
      >
        <Show when={shown().length > 0} fallback={<div class="panel-empty">{props.rows().length === 0 ? props.empty() : t('live.noMatch')}</div>}>
          <div class="panel-spacer" style={{ height: `${shown().length * ROW_HEIGHT}px` }}>
            <For each={windowed()}>
              {(item) => (
                <div
                  role="listitem"
                  class="row"
                  classList={{ selected: selected() === item.row.key }}
                  style={{ transform: `translateY(${item.index * ROW_HEIGHT}px)` }}
                >
                  <Show when={props.selection?.on()}>
                    <input
                      type="checkbox"
                      class="row-check"
                      aria-label={props.selection!.label(item.row)}
                      checked={props.selection!.has(item.row.key)}
                      onChange={() => props.selection!.toggle(item.row.key)}
                    />
                  </Show>
                  <button type="button" class="row-button" aria-expanded={selected() === item.row.key} onClick={() => select(item.row.key)}>
                    {props.summary(item.row)}
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
      <Show when={current()} keyed>
        {(row) => (
          <div class="panel-detail" role="region" aria-label={t('live.details')}>
            <button type="button" class="icon-button small detail-close" aria-label={t('kit.close')} onClick={() => setSelected(undefined)}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
            {props.detail(row)}
          </div>
        )}
      </Show>
    </section>
  );
}
