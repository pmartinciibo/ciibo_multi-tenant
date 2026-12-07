import React, { useState } from 'react';
import { api, boot } from './api.js';
import { Field } from './ui/fields.jsx';
import { ErrorMessage } from './ui/feedback.jsx';

// Where to go after signing in: the page that sent us here, when it is a path on this site.
function destination() {
  const returnUrl = new URLSearchParams(window.location.search).get('returnUrl') || '';
  const base = boot.basePath || '';
  const local = returnUrl.startsWith('/') && !returnUrl.startsWith('//') && !returnUrl.startsWith('/\\');
  return local && returnUrl.startsWith(`${base}/`) ? returnUrl : `${base}/`;
}

// Code login: email address or phone number, then the six-digit code.
export function Login() {
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('identifier');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const start = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api('/api/v1/platform/auth/start', { method: 'POST', body: { identifier } });
      if (result.signedIn) window.location.href = destination();
      else setStep('code');
    });
  };

  const verify = (event) => {
    event.preventDefault();
    run(async () => {
      await api('/api/v1/platform/auth/verify', { method: 'POST', body: { identifier, code } });
      window.location.href = destination();
    });
  };

  return (
    <section className="panel login">
      <h2 className="panel-title">Sign in</h2>
      <ErrorMessage error={error} />
      {step === 'identifier' ? (
        <form className="form-stack" onSubmit={start}>
          <Field label="Email address or mobile number">
            <input type="text" autoFocus value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
          </Field>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
        </form>
      ) : (
        <form className="form-stack" onSubmit={verify}>
          <p className="muted">If an account matches {identifier}, we sent it a six-digit code.</p>
          <Field label="Code">
            <input type="text" autoFocus inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" required />
          </Field>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => setStep('identifier')}>Use a different address</button>
        </form>
      )}
    </section>
  );
}
