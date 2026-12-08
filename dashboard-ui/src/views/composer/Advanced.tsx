// The advanced form: the request matcher in full (id, method and path, either negated with a leading `!`, headers,
// query, cookies and path parameters one per line, the body by type, TLS, priority, times and time to live) and one of
// five actions: a response, a forward, an error, or a template that renders the response or the forwarded request.
// Lines without a separator are reported, not sent.
import { createSignal, For, type JSX, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { hasPanel, panelStart } from '../../lib/actionPanels.ts';
import { bodyFieldsOf, isFieldBodyType, newBodyState } from '../../lib/bodyMatchers.ts';
import { ACTIONS, type AdvancedForm, BODY_TYPES, ignoredLines, METHODS, OTHER_ACTIONS, validClientIp } from '../../lib/mockForm.ts';
import { ACTION_FIELDS } from '../../lib/actionPanels.ts';
import { withMatcherLine } from '../../lib/matcherTools.ts';
import { Fields } from './Fields.tsx';
import { DateTimeDialog } from './MatcherTools.tsx';
import { TemplateEditor } from './Template.tsx';

/** The API's scheme words, shown as they are. */
const SCHEMES = { HTTP: 'HTTP', HTTPS: 'HTTPS' } as const;

type LineField = 'headers' | 'query' | 'cookies' | 'pathParameters' | 'responseHeaders';

export function Advanced(props: { form: AdvancedForm; set: (patch: Partial<AdvancedForm>) => void; base: string; stepsReplace: boolean }) {
  const ignored = () => ignoredLines(props.form);
  const binary = () => props.form.action === 'other' && props.form.otherAction === 'binaryResponse';
  const [dateTime, setDateTime] = createSignal(false);
  const text = (key: keyof AdvancedForm, label: string, extra: JSX.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label class="field">
      <span>{label}</span>
      <input {...extra} spellcheck={false} value={String(props.form[key])} onInput={(e) => props.set({ [key]: e.currentTarget.value } as Partial<AdvancedForm>)} />
    </label>
  );
  const lines = (key: LineField, label: string, hint: string) => (
    <label class="field">
      <span>{label}</span>
      <textarea rows="3" class="code" spellcheck={false} placeholder={hint} value={props.form[key]} onInput={(e) => props.set({ [key]: e.currentTarget.value } as Partial<AdvancedForm>)} />
      <Show when={ignored()[key]}>{(numbers) => <span class="field-error">{t('mocks.adv.ignoredLines', { lines: numbers().join(', ') })}</span>}</Show>
    </label>
  );
  return (
    <div class="mock-form">
      <fieldset class="mock-section">
        <legend>{t('mocks.adv.request')}</legend>
        <Show when={!binary()}>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.method')}</span>
            <input list="mock-methods" spellcheck={false} value={props.form.method} placeholder={t('mocks.anyMethod')} onInput={(e) => props.set({ method: e.currentTarget.value })} />
            <datalist id="mock-methods">
              <For each={METHODS}>{(m) => <option value={m} />}</For>
            </datalist>
          </label>
          <div class="field-grow">{text('path', t('mocks.path'))}</div>
        </div>
        <p class="muted">{t('mocks.adv.negate')}</p>
        </Show>
        <Show when={binary()}>
          <label class="field">
            <span>{t('mocks.adv.binaryRequest')}</span>
            <textarea rows="2" class="code" spellcheck={false} placeholder={t('mocks.adv.binaryRequestHint')} value={props.form.binaryRequest} onInput={(e) => props.set({ binaryRequest: e.currentTarget.value })} />
          </label>
        </Show>
        <Show when={!binary()}>
        {lines('headers', t('mocks.adv.headers'), t('mocks.adv.headersHint'))}
        {lines('query', t('mocks.adv.query'), t('mocks.adv.queryHint'))}
        {lines('cookies', t('mocks.adv.cookies'), t('mocks.adv.queryHint'))}
        {lines('pathParameters', t('mocks.adv.pathParameters'), t('mocks.adv.pathParametersHint'))}
        <div>
          <button type="button" class="button" onClick={() => setDateTime(true)}>
            {t('mocks.dateTime.open')}
          </button>
        </div>
        </Show>
        <Show when={dateTime()}>
          <DateTimeDialog
            onClose={() => setDateTime(false)}
            onInsert={(target, name, matcher) => {
              props.set({ [target]: withMatcherLine(props.form[target], name, target === 'query' || target === 'cookies' ? '=' : ': ', matcher) } as Partial<AdvancedForm>);
              setDateTime(false);
            }}
          />
        </Show>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.adv.bodyType')}</span>
            <select value={props.form.bodyType} onChange={(e) => {
                const bodyType = e.currentTarget.value as AdvancedForm['bodyType'];
                props.set(isFieldBodyType(bodyType) ? { bodyType, bodyState: newBodyState(bodyType) } : { bodyType });
              }}>
              <For each={BODY_TYPES}>{(type) => <option value={type}>{t(`mocks.adv.body.${type === '' ? 'ANY' : type}`)}</option>}</For>
            </select>
          </label>
          <Show when={props.form.bodyType === 'JSON'}>
            <label class="field-inline">
              <input type="checkbox" checked={props.form.jsonStrict} onChange={(e) => props.set({ jsonStrict: e.currentTarget.checked })} />
              <span>{t('mocks.adv.jsonStrict')}</span>
            </label>
          </Show>
          <Show when={props.form.bodyType === 'STRING'}>
            <label class="field-inline">
              <input type="checkbox" checked={props.form.subString} onChange={(e) => props.set({ subString: e.currentTarget.checked })} />
              <span>{t('mocks.adv.subString')}</span>
            </label>
          </Show>
          <Show when={props.form.bodyType !== '' && props.form.bodyType !== 'OTHER'}>
            <label class="field-inline">
              <input type="checkbox" checked={props.form.bodyNot} onChange={(e) => props.set({ bodyNot: e.currentTarget.checked })} />
              <span>{t('mocks.adv.bodyNot')}</span>
            </label>
          </Show>
        </div>
        <Show when={isFieldBodyType(props.form.bodyType)}>
          <Fields defs={bodyFieldsOf(props.form.bodyType)} state={props.form.bodyState} set={(bodyState) => props.set({ bodyState })} />
        </Show>
        <Show when={props.form.bodyType !== '' && !isFieldBodyType(props.form.bodyType)}>
          <label class="field">
            <span>{props.form.bodyType === 'OTHER' ? t('mocks.adv.bodyMatcher') : t('mocks.adv.requestBody')}</span>
            <textarea rows="4" class="code" spellcheck={false} value={props.form.body} onInput={(e) => props.set({ body: e.currentTarget.value })} />
          </label>
        </Show>
        <div class="filter-row">
          <label class="field">
            <span>{t('mocks.adv.secure')}</span>
            <select value={props.form.secure} onChange={(e) => props.set({ secure: e.currentTarget.value as AdvancedForm['secure'] })}>
              <option value="any">{t('mocks.adv.secure.any')}</option>
              <option value="https">{t('mocks.adv.secure.https')}</option>
              <option value="http">{t('mocks.adv.secure.http')}</option>
            </select>
          </label>
          {text('id', t('mocks.adv.id'), { placeholder: t('mocks.adv.idHint') })}
        </div>
        <Show when={!binary()}>
          <label class="field">
            <span>{t('mocks.adv.clientIp')}</span>
            <input spellcheck={false} placeholder={t('mocks.adv.clientIpHint')} value={props.form.clientIp} onInput={(e) => props.set({ clientIp: e.currentTarget.value })} />
            <Show when={props.form.clientIp.trim() !== '' && !validClientIp(props.form.clientIp.trim())}>
              <span class="field-error">{t('mocks.problem.clientIp')}</span>
            </Show>
          </label>
        </Show>
      </fieldset>
      <fieldset class="mock-section">
        <legend>{t('mocks.adv.limits')}</legend>
        <div class="filter-row">
          {text('priority', t('mocks.adv.priority'), { inputMode: 'numeric' })}
          {text('times', t('mocks.adv.times'), { inputMode: 'numeric', placeholder: t('mocks.adv.unlimited') })}
          {text('timeToLive', t('mocks.adv.ttl'), { inputMode: 'numeric', placeholder: t('mocks.adv.unlimited') })}
        </div>
      </fieldset>
      <fieldset class="mock-section">
        <legend>{t('mocks.adv.action')}</legend>
        <Show when={props.stepsReplace}>
          <p class="banner" role="note">{t('mocks.steps.replace')}</p>
        </Show>
        <div class="field-inline" classList={{ 'is-muted': props.stepsReplace }}>
          <For each={ACTIONS}>
            {(action) => (
              <label class="field-inline">
                <input type="radio" name="mock-action" checked={props.form.action === action} onChange={() => props.set({ action })} />
                <span>{t(`mocks.adv.action.${action}`)}</span>
              </label>
            )}
          </For>
        </div>
        <Show when={props.form.action === 'response'}>
          <div class="filter-row">
            {text('status', t('mocks.status'), { inputMode: 'numeric' })}
            {text('delayMs', t('mocks.adv.delay'), { inputMode: 'numeric' })}
          </div>
          {lines('responseHeaders', t('mocks.adv.responseHeaders'), t('mocks.adv.headersHint'))}
          <label class="field">
            <span>{t('mocks.body')}</span>
            <textarea rows="6" class="code" spellcheck={false} value={props.form.responseBody} onInput={(e) => props.set({ responseBody: e.currentTarget.value })} />
          </label>
        </Show>
        <Show when={props.form.action === 'forward'}>
          <div class="filter-row">
            <div class="field-grow">{text('forwardHost', t('mocks.adv.host'))}</div>
            {text('forwardPort', t('mocks.adv.port'), { inputMode: 'numeric' })}
            <label class="field">
              <span>{t('mocks.adv.scheme')}</span>
              <select value={props.form.forwardScheme} onChange={(e) => props.set({ forwardScheme: e.currentTarget.value as AdvancedForm['forwardScheme'] })}>
                <option value="HTTP">{SCHEMES.HTTP}</option>
                <option value="HTTPS">{SCHEMES.HTTPS}</option>
              </select>
            </label>
          </div>
        </Show>
        <Show when={props.form.action === 'template' || props.form.action === 'forwardTemplate'}>
          <TemplateEditor
            forward={props.form.action === 'forwardTemplate'}
            templateType={props.form.templateType}
            template={props.form.template}
            set={(patch) => props.set(patch)}
            base={props.base}
          />
          <div class="filter-row">{text('delayMs', t('mocks.adv.delay'), { inputMode: 'numeric' })}</div>
        </Show>
        <Show when={props.form.action === 'other'}>
          <label class="field">
            <span>{t('mocks.adv.otherAction')}</span>
            <select value={props.form.otherAction} onChange={(e) => {
                const otherAction = e.currentTarget.value as AdvancedForm['otherAction'];
                props.set(hasPanel(otherAction) ? { otherAction, actionState: panelStart(otherAction) } : { otherAction });
              }}>
              <For each={OTHER_ACTIONS}>{(key) => <option value={key}>{t(`mocks.adv.other.${key}`)}</option>}</For>
            </select>
          </label>
          <Show
            when={hasPanel(props.form.otherAction)}
            fallback={
              <label class="field">
                <span>{t('mocks.adv.otherJson', { field: props.form.otherAction })}</span>
                <textarea rows="8" class="code" spellcheck={false} value={props.form.otherJson} onInput={(e) => props.set({ otherJson: e.currentTarget.value })} />
              </label>
            }
          >
            <Fields defs={ACTION_FIELDS[props.form.otherAction] ?? []} state={props.form.actionState} set={(actionState) => props.set({ actionState })} />
          </Show>
        </Show>
        <Show when={props.form.action === 'error'}>
          <label class="field-inline">
            <input type="checkbox" checked={props.form.dropConnection} onChange={(e) => props.set({ dropConnection: e.currentTarget.checked })} />
            <span>{t('mocks.adv.dropConnection')}</span>
          </label>
          <label class="field">
            <span>{t('mocks.adv.responseBytes')}</span>
            <textarea rows="3" class="code" spellcheck={false} value={props.form.responseBytes} onInput={(e) => props.set({ responseBytes: e.currentTarget.value })} />
          </label>
        </Show>
      </fieldset>
    </div>
  );
}
