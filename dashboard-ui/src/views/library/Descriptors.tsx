// gRPC descriptors: upload a compiled descriptor set (protoc --descriptor_set_out), see the services and methods the
// server now knows, or clear them all.
import { createSignal, For, onMount, Show } from 'solid-js';
import { t } from '../../i18n/index.ts';
import { Confirm } from '../../kit/Dialog.tsx';
import { toast } from '../../kit/toast.ts';
import { type GrpcService, readServices } from '../../lib/grpc.ts';
import { call, json } from '../../shell/api.ts';
import { reason } from './shared.ts';

export function Descriptors(props: { base: string }) {
  const [services, setServices] = createSignal<GrpcService[]>([]);
  const [file, setFile] = createSignal<File | undefined>();
  const [clearing, setClearing] = createSignal(false);

  const refresh = async () => setServices(readServices(json(await call(props.base, 'grpc/services', { method: 'PUT' }))) ?? []);
  onMount(() => void refresh());

  const upload = async () => {
    const chosen = file();
    if (chosen === undefined) return;
    const answer = await call(props.base, 'grpc/descriptors', { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: await chosen.arrayBuffer() });
    if (answer.status >= 200 && answer.status < 300) toast(t('lib.grpc.uploaded'), 'success');
    else toast(reason(answer, t('lib.unreachable')), 'error');
    await refresh();
  };
  const clear = async () => {
    const answer = await call(props.base, 'grpc/clear', { method: 'PUT' });
    if (answer.status >= 200 && answer.status < 300) toast(t('lib.grpc.cleared'), 'success');
    else toast(reason(answer, t('lib.unreachable')), 'error');
    await refresh();
  };

  return (
    <div class="mock-form">
      <form
        class="filter-row"
        aria-label={t('lib.grpc.upload')}
        onSubmit={(e) => {
          e.preventDefault();
          void upload();
        }}
      >
        <label class="field">
          <span>{t('lib.grpc.file')}</span>
          <input type="file" accept=".desc,.dsc,.pb,.protoset,.bin" onChange={(e) => setFile(e.currentTarget.files?.[0])} />
        </label>
        <button type="submit" class="button button-primary" disabled={file() === undefined}>
          {t('lib.grpc.upload')}
        </button>
        <button type="button" class="button button-danger" disabled={services().length === 0} onClick={() => setClearing(true)}>
          {t('lib.grpc.clear')}
        </button>
      </form>
      <p class="muted">{t('lib.grpc.about')}</p>
      <Show when={services().length > 0} fallback={<p class="muted">{t('lib.grpc.empty')}</p>}>
        <table class="table" aria-label={t('lib.grpc.services')}>
          <thead>
            <tr>
              <th>{t('lib.grpc.col.service')}</th>
              <th>{t('lib.grpc.col.methods')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={services()}>
              {(s) => (
                <tr>
                  <td>
                    <code>{s.name}</code>
                  </td>
                  <td>{s.methods.map((m) => m.name).join(', ')}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
      <Confirm open={clearing()} title={t('lib.grpc.clear')} message={t('lib.grpc.clearConfirm')} confirm={t('lib.grpc.clear')} danger onConfirm={() => void clear()} onClose={() => setClearing(false)} />
    </div>
  );
}
