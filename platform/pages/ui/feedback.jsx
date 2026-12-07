import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describeError } from './format.js';

export function Spinner({ small = false }) {
  return <div className={small ? 'spinner small' : 'spinner'} aria-hidden="true" />;
}

export function Loading({ more = false, text = 'Loading...' }) {
  return (
    <div className={more ? 'loading more' : 'loading'} role="status" aria-live="polite">
      <Spinner small={more} />
      {!more && <span>{text}</span>}
    </div>
  );
}

export function ErrorMessage({ error }) {
  if (!error) return null;
  return <div className="error-message" role="alert">{typeof error === 'string' ? error : describeError(error)}</div>;
}

// The page's message area: one message at a time, above the list. Success messages clear after 6 seconds.
// Returns [area, { success(text), error(errorOrText), clear() }].
export function useMessages() {
  const [message, setMessage] = useState(null);
  const timer = useRef(null);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setMessage(null);
  }, []);
  const success = useCallback((text) => {
    clearTimeout(timer.current);
    setMessage({ kind: 'success', text });
    timer.current = setTimeout(() => setMessage(null), 6000);
  }, []);
  const error = useCallback((value) => {
    clearTimeout(timer.current);
    setMessage({ kind: 'error', text: typeof value === 'string' ? value : describeError(value) });
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const area = (
    <div id="messageContainer" aria-live="polite">
      {message?.kind === 'success' && <div className="success-message">{message.text}</div>}
      {message?.kind === 'error' && <div className="error-message" role="alert">{message.text}</div>}
    </div>
  );
  return [area, { success, error, clear }];
}

// Blocks the page with a full-screen wait overlay while `task` runs. Resolves or rejects with the task.
export async function withWait(task, text = 'Working...') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  root.render(
    <div className="wait-overlay" role="status" aria-live="polite">
      <Spinner />
      <span>{text}</span>
    </div>,
  );
  try {
    return await task();
  } finally {
    root.unmount();
    host.remove();
  }
}
