// "Create from this": the hand-offs a logged or recorded request offers into the other views. A new mock (Mocks), a
// breakpoint for its method and path (Breakpoints), a verification of it (Verify), and chaos for the host it went to
// (Chaos). An item that lacks what it needs is disabled and says why.
import { Show } from 'solid-js';
import { t } from '../i18n/index.ts';
import { Icon } from '../kit/Icon.tsx';
import { Menu } from '../kit/Menu.tsx';
import { createFromQueries } from '../lib/handoffs.ts';
import { verificationQuery } from '../lib/verification.ts';
import { handToMocks } from './handoff.ts';
import { navigate } from './router.ts';

export interface CreateFromProps {
  request: Record<string, unknown>;
  /** the response the request got, when there was one: a new mock answers with it */
  status?: number | undefined;
  /** opens the caller's own way of making a mock (capture), instead of a plain draft */
  onMock?: () => void;
}

function Item(props: { label: string; reason: string | undefined; onChoose: () => void }) {
  return (
    <button type="button" role="menuitem" class="menu-item" disabled={props.reason !== undefined} onClick={() => props.onChoose()}>
      <span class="menu-item-title">{props.label}</span>
      <Show when={props.reason}>{(reason) => <span class="menu-item-note">{reason()}</span>}</Show>
    </button>
  );
}

export function CreateFromMenu(props: CreateFromProps) {
  const q = () => createFromQueries(props.request);
  const mock = () => {
    if (props.onMock !== undefined) {
      props.onMock();
      return;
    }
    const { method, path } = q();
    handToMocks({ kind: 'draft', expectation: { httpRequest: { ...(method ? { method } : {}), ...(path ? { path } : {}) }, httpResponse: { statusCode: props.status ?? 200 } } });
  };
  return (
    <Menu
      class="button"
      label={
        <>
          {t('shell.createFrom.label')}
          <Icon name="chevron" />
        </>
      }
    >
      <Item label={t('shell.createFrom.mock')} reason={undefined} onChoose={mock} />
      <Item
        label={t('shell.createFrom.breakpoint')}
        reason={q().breakpoint === undefined ? t('shell.createFrom.noMethodOrPath') : undefined}
        onChoose={() => navigate('breakpoints', q().breakpoint)}
      />
      <Item label={t('shell.createFrom.verify')} reason={undefined} onChoose={() => navigate('verification', verificationQuery(props.request))} />
      <Item
        label={q().host ? t('shell.createFrom.chaos', { host: q().host }) : t('shell.createFrom.chaosNoHost')}
        reason={q().chaos === undefined ? t('shell.createFrom.noHost') : undefined}
        onChoose={() => navigate('chaos', q().chaos)}
      />
    </Menu>
  );
}
