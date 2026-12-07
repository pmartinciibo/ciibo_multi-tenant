import React, { useState } from 'react';
import { api, errorText } from './api.js';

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
      if (result.signedIn) window.location.reload();
      else setStep('code');
    });
  };

  const verify = (event) => {
    event.preventDefault();
    run(async () => {
      await api('/api/v1/platform/auth/verify', { method: 'POST', body: { identifier, code } });
      window.location.reload();
    });
  };

  return (
    <div className="card login">
      <h1>Sign in</h1>
      {step === 'identifier' ? (
        <form className="stack" onSubmit={start}>
          <label>
            Email address or mobile number
            <input autoFocus value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
          </label>
          <button disabled={busy}>Send code</button>
        </form>
      ) : (
        <form className="stack" onSubmit={verify}>
          <p className="muted">If an account matches {identifier}, we sent it a six-digit code.</p>
          <label>
            Code
            <input autoFocus inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required />
          </label>
          <button disabled={busy}>Sign in</button>
          <button type="button" className="secondary" onClick={() => setStep('identifier')}>Use a different address</button>
        </form>
      )}
      {error && <p className="error">{errorText(error)}</p>}
    </div>
  );
}
