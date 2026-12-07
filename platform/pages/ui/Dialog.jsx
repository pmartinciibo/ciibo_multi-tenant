import React, { useEffect, useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describeError } from './format.js';

// Modal dialogs. Pages never use the browser's alert, confirm or prompt, and never edit a record in place:
// confirmations, notices and every create or edit form open here.
//
// Built on <dialog>.showModal(): focus stays inside and the page behind is inert. Dialogs sit 30px from
// the top. A click on the backdrop never closes one; only its buttons, the × and Escape do.

const SIZES = { confirm: 'modal modal-confirm', picker: 'modal modal-picker', form: 'modal' };

function useShowModal(ref) {
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.open && dialog.close();
  }, []);
}

// A create or edit form. Render it while open and remove it in onClose. onSave may be async: when it
// throws, the error shows inside the dialog and it stays open; when it succeeds, onClose runs.
// Never render one inside another <form>: forms cannot nest, even though the dialog shows on top.
export function FormDialog({
  title,
  submitLabel = 'Save',
  submitVariant = 'primary',
  submitDisabled = false,
  size = 'form',
  onSave,
  onClose,
  children,
}) {
  const ref = useRef(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useShowModal(ref);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave();
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  const close = () => !busy && onClose();

  return (
    <dialog
      ref={ref}
      className={SIZES[size]}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <form onSubmit={submit} noValidate={false}>
        <div className="modal-header">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="modal-close" aria-label="Close" onClick={close}>&times;</button>
        </div>
        <div className="modal-body">{children}</div>
        {error && <div className="form-error" role="alert">{describeError(error)}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className={`btn btn-${submitVariant}`} disabled={busy || submitDisabled}>{busy ? 'Saving…' : submitLabel}</button>
        </div>
      </form>
    </dialog>
  );
}

// A read-only dialog (a list or log to look at): a header with ×, the content, and Close.
export function ViewDialog({ title, size = 'form', onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useShowModal(ref);
  return (
    <dialog
      ref={ref}
      className={SIZES[size]}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <h3 id={titleId}>{title}</h3>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>&times;</button>
      </div>
      <div className="modal-body">{children}</div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

function MessageDialog({ title, message, confirmLabel, cancelLabel, danger, onClose }) {
  const ref = useRef(null);
  const titleId = useId();
  useShowModal(ref);

  return (
    <dialog
      ref={ref}
      className="modal modal-confirm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose(false);
      }}
    >
      <h3 id={titleId}>{title}</h3>
      {message && <p className="modal-message">{message}</p>}
      <div className="modal-actions">
        {/* Cancel comes first, so it holds the initial focus and Enter never confirms by accident. */}
        {cancelLabel && <button type="button" className="btn btn-secondary" onClick={() => onClose(false)}>{cancelLabel}</button>}
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => onClose(true)}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}

function open(props) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = (result) => {
      resolve(result);
      // Unmount after the click that closed it has finished.
      setTimeout(() => {
        root.unmount();
        host.remove();
      });
    };
    root.render(<MessageDialog {...props} onClose={close} />);
  });
}

// Asks a question. Resolves true when confirmed, false when cancelled or dismissed with Escape.
// The message states the consequence; destructive actions pass danger.
export function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  return open({ title, message, confirmLabel, cancelLabel, danger });
}

// Shows a result or notice with a single OK. Resolves when it is dismissed.
export function alertDialog({ title, message, buttonLabel = 'OK' }) {
  return open({ title, message, confirmLabel: buttonLabel }).then(() => undefined);
}
