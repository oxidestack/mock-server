import { createEffect, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n/index.ts';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** `wide` for dialogs with tables or forms side by side */
  size?: 'normal' | 'wide';
  children: JSX.Element;
  footer?: JSX.Element;
}

/** A modal dialog over the native `<dialog>`: focus moves in and back, Escape and the close button close it. */
export function Dialog(props: DialogProps) {
  let element: HTMLDialogElement | undefined;
  // Modal only while connected: a dialog moved in the document (a Suspense boundary inserting what it rendered
  // offscreen) loses its modal state and is shown again as modal once it is in place.
  const sync = () => {
    if (element === undefined) return;
    if (props.open && element.isConnected && !element.matches(':modal')) {
      if (element.open) element.close();
      element.showModal();
    }
    if (!props.open && element.open) element.close();
  };
  createEffect(sync);
  onMount(() => queueMicrotask(sync));
  onCleanup(() => element?.open && element.close());
  return (
    <dialog
      ref={element}
      class={`dialog ${props.size === 'wide' ? 'dialog-wide' : ''}`}
      aria-label={props.title}
      onClose={() => props.open && props.onClose()}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <Show when={props.open}>
        <header class="dialog-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-button" aria-label={t('kit.close')} onClick={() => props.onClose()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </header>
        <div class="dialog-body">{props.children}</div>
        <Show when={props.footer}>
          <footer class="dialog-foot">{props.footer}</footer>
        </Show>
      </Show>
    </dialog>
  );
}

export interface ConfirmProps {
  open: boolean;
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** A yes/no question; the confirming button says what it does. */
export function Confirm(props: ConfirmProps) {
  return (
    <Dialog
      open={props.open}
      title={props.title}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="button" onClick={() => props.onClose()}>
            {t('kit.cancel')}
          </button>
          <button
            type="button"
            class={`button ${props.danger ? 'button-danger' : 'button-primary'}`}
            onClick={() => {
              props.onConfirm();
              props.onClose();
            }}
          >
            {props.confirm}
          </button>
        </>
      }
    >
      <p>{props.message}</p>
    </Dialog>
  );
}
