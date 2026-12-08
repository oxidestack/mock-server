// The request filter: narrows what the server sends on the live socket (the server applies it), plus "show forwarded"
// on our side, and named presets.
import { createEffect, createSignal, For, type Signal, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { badPathRegex, EMPTY_FILTER, type FilterForm, matcher, type Preset, readPresets, savePreset, type TriState } from '../../lib/filter.ts';
import { KEYS } from '../../lib/storage.ts';
import { useFeed } from '../../shell/feedContext.ts';
import type { Feed } from '../../shell/feeds.ts';
import { local } from '../../shell/store.ts';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/** The filter form per feed, so the filter set in one view is still what the next view shows (the feed holds it). */
const forms = new WeakMap<Feed, Signal<FilterForm>>();

export function FilterBar(props: { showForwarded?: (() => boolean) | undefined; setShowForwarded?: ((on: boolean) => void) | undefined }) {
  const feed = useFeed();
  let signal = forms.get(feed);
  if (signal === undefined) {
    signal = createSignal<FilterForm>({ ...EMPTY_FILTER });
    forms.set(feed, signal);
  }
  const [form, setForm] = signal;
  const [presets, setPresets] = createSignal<Preset[]>(readPresets(local.getItem(KEYS.filterPresets)));
  const [presetName, setPresetName] = createSignal('');
  createEffect(() => feed.setFilter(matcher(form())));
  // editing a field turns the filter on
  const edit = <K extends keyof FilterForm>(key: K, value: FilterForm[K]) => setForm((f) => ({ ...f, [key]: value, enabled: key === 'enabled' ? (value as boolean) : true }));
  const storePresets = (list: Preset[]) => {
    setPresets(list);
    local.setItem(KEYS.filterPresets, JSON.stringify(list));
  };
  const tri = (key: 'secure' | 'keepAlive') => (
    <label class="field">
      <span>{t(`live.filter.${key}`)}</span>
      <select value={form()[key]} onChange={(event) => edit(key, event.currentTarget.value as TriState)}>
        <option value="any">{t('live.filter.any')}</option>
        <option value="yes">{t('live.filter.yes')}</option>
        <option value="no">{t('live.filter.no')}</option>
      </select>
    </label>
  );
  const area = (key: 'headers' | 'query' | 'cookies') => (
    <label class="field">
      <span>{t(`live.filter.${key}`)}</span>
      <textarea rows="2" value={form()[key]} placeholder={t(`live.filter.${key}Hint`)} onInput={(event) => edit(key, event.currentTarget.value)} />
    </label>
  );
  return (
    <div class="filter-bar" role="region" aria-label={t('live.filter.title')}>
      <div class="filter-row">
        <label class="field-inline">
          <input type="checkbox" checked={form().enabled} onChange={(event) => edit('enabled', event.currentTarget.checked)} />
          <span>{t('live.filter.enabled')}</span>
        </label>
        <label class="field">
          <span>{t('live.filter.method')}</span>
          <select value={form().method} onChange={(event) => edit('method', event.currentTarget.value)}>
            <option value="">{t('live.filter.anyMethod')}</option>
            <For each={METHODS}>{(method) => <option value={method}>{method}</option>}</For>
          </select>
        </label>
        <label class="field grow">
          <span>{t('live.filter.path')}</span>
          <input value={form().path} placeholder={t('live.filter.pathHint')} onInput={(event) => edit('path', event.currentTarget.value)} />
          <Show when={badPathRegex(form().path)}>
            <span class="field-error">{t('live.filter.badRegex')}</span>
          </Show>
        </label>
        <label class="field grow">
          <span>{t('live.filter.body')}</span>
          <input value={form().bodyContains} onInput={(event) => edit('bodyContains', event.currentTarget.value)} />
        </label>
        {tri('secure')}
        {tri('keepAlive')}
      </div>
      <div class="filter-row">
        {area('headers')}
        {area('query')}
        {area('cookies')}
      </div>
      <div class="filter-row">
        <Show when={props.showForwarded !== undefined && props.setShowForwarded !== undefined}>
          <label class="field-inline">
            <input type="checkbox" checked={props.showForwarded!()} onChange={(event) => props.setShowForwarded!(event.currentTarget.checked)} />
            <span>{t('live.filter.showForwarded')}</span>
          </label>
        </Show>
        <button type="button" class="button" onClick={() => setForm({ ...EMPTY_FILTER })}>
          {t('live.filter.clear')}
        </button>
        <span class="filter-presets">
          <input aria-label={t('live.filter.presetName')} placeholder={t('live.filter.presetName')} value={presetName()} onInput={(event) => setPresetName(event.currentTarget.value)} />
          <button
            type="button"
            class="button"
            disabled={presetName().trim() === ''}
            onClick={() => {
              storePresets(savePreset(presets(), { name: presetName().trim(), filter: form() }));
              setPresetName('');
            }}
          >
            {t('live.filter.save')}
          </button>
          <For each={presets()}>
            {(preset) => (
              <span class="preset">
                <button type="button" class="link-button" title={t('live.filter.apply')} onClick={() => setForm({ ...preset.filter })}>
                  {preset.name}
                </button>
                <button
                  type="button"
                  class="icon-button small"
                  aria-label={t('live.filter.deletePreset', { name: preset.name })}
                  onClick={() => storePresets(presets().filter((p) => p.name !== preset.name))}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </span>
            )}
          </For>
        </span>
      </div>
    </div>
  );
}
