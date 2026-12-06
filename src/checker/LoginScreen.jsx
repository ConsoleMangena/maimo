import { useState } from 'react';
import { SAMPLE_ACCOUNT, signIn } from '../lib/auth.js';

/**
 * The door: nothing but this form until the session cookie is in place.
 * The sample account is seeded into SQLite on first boot, so the demo can sign
 * in with one click.
 */
export default function LoginScreen({ institution, onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event, credentials) {
    event?.preventDefault();
    const next = credentials ?? { email, password };
    if (!next.email.trim() || !next.password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await signIn(next.email, next.password));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  function useSample() {
    setEmail(SAMPLE_ACCOUNT.email);
    setPassword(SAMPLE_ACCOUNT.password);
    submit(null, SAMPLE_ACCOUNT);
  }

  return (
    <section className="login" aria-live="polite">
      <div className="login__head">
        <span className="login__eyebrow">Policy compliance desk</span>
        <h2>Sign in</h2>
        <p className="hint">
          {institution} staff need an account before checking an answer. Sessions last seven days.
        </p>
      </div>

      <form className="login__form" onSubmit={submit}>
        <label>
          Email
          <input
            type="email"
            name="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            required
          />
        </label>

        {error && <p className="hint hint--error">{error}</p>}

        <div className="login__actions">
          <button type="submit" className="button button--primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <button type="button" className="button button--ghost" onClick={useSample} disabled={busy}>
            Use the sample account
          </button>
        </div>
      </form>

      <p className="login__sample hint">
        Sample account <code>{SAMPLE_ACCOUNT.email}</code> · password{' '}
        <code>{SAMPLE_ACCOUNT.password}</code>
      </p>
    </section>
  );
}
