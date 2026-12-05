import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  /** Shown inside the dialog (e.g. a failed money action). */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(props.busy);
  busyRef.current = props.busy;
  const { open } = props;
  // Latest onCancel without re-running the focus effect on every parent render.
  const cancelRef = useRef(props.onCancel);
  cancelRef.current = props.onCancel;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    // Danger actions start on Cancel so a stray Enter never confirms them.
    (props.danger ? cancelBtnRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) cancelRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!props.open) return null;
  return (
    <div className="dialog-backdrop" onClick={() => !props.busy && props.onCancel()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
        <h2 id={id} style={{ fontSize: 20 }}>{props.title}</h2>
        {props.body && <div className="muted">{props.body}</div>}
        {props.error && <p className="alert" role="alert" style={{ marginTop: 12 }}>{props.error}</p>}
        <div className="dialog-actions">
          <button ref={cancelBtnRef} type="button" className="btn btn-ghost" onClick={() => !props.busy && props.onCancel()}>{t('common.cancel')}</button>
          <button ref={confirmRef} type="button" className={`btn ${props.danger ? 'btn-danger' : 'btn-accent'}`} disabled={props.busy} onClick={props.onConfirm}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
