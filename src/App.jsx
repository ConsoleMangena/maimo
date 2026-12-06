import { useEffect, useState } from 'react';
import Checker from './checker/Checker.jsx';
import LoginScreen from './checker/LoginScreen.jsx';
import policies from '../data/policies.json';
import amendments from '../data/amendments.json';
import { currentUser, signOut } from './lib/auth.js';

// The pack is bundled at build time: no upload, no editing, nothing stored.
const CORPUS = { policies, amendments };

export default function App() {
  // undefined = still asking the server, null = signed out, object = signed in.
  const [user, setUser] = useState(undefined);
  const counts = {
    documents: policies.documents?.length ?? 0,
    clauses: policies.clauses?.length ?? 0,
    amendments: amendments.amendments?.length ?? 0,
  };
  const institution = policies.institution || 'University';

  useEffect(() => {
    document.title = `${institution} — Hallucination Hunt`;
  }, [institution]);

  useEffect(() => {
    let live = true;
    currentUser()
      .then((found) => live && setUser(found))
      .catch(() => live && setUser(null));
    return () => {
      live = false;
    };
  }, []);

  async function leave() {
    await signOut();
    setUser(null);
  }

  return (
    <>
      <header className="masthead">
        <div className="masthead__inner">
          <div className="masthead__bar">
            <div className="wordmark">
              <svg className="wordmark__mark" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="9" fill="var(--brand)" />
                <path
                  d="M9.4 16.6l4.3 4.3L22.6 12"
                  fill="none"
                  stroke="#fff"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="24.4" cy="8.6" r="2.1" fill="var(--gold)" />
              </svg>
              <span className="wordmark__text">
                <span className="wordmark__institution">{institution}</span>
                <span className="wordmark__office">Academic Policy Office</span>
              </span>
            </div>

            {user ? (
              <div className="session">
                <span className="session__who">{user.name}</span>
                <button type="button" className="link-button" onClick={leave}>
                  Sign out
                </button>
              </div>
            ) : (
              <span className="masthead__chip">Policy compliance desk</span>
            )}
          </div>

          <h1>Hallucination Hunt</h1>
          <p className="masthead__sub">Claim checker for university policy answers</p>
          <p className="lede">
            Paste an AI-written answer about your regulations. Every claim comes back TRUE or
            FALSE with the clause that proves it, including rules changed by the amendments
            register.
          </p>

          <ul className="masthead__facts">
            <li>
              <strong>{counts.clauses}</strong> clauses
            </li>
            <li>
              <strong>{counts.documents}</strong> documents
            </li>
            <li>
              <strong>{counts.amendments}</strong> amendments
            </li>
            <li className="masthead__facts-local">checked locally · no API needed</li>
          </ul>
        </div>
      </header>

      <main className="page-main">
        {user === undefined ? (
          <section className="results results--empty">
            <p className="hint">Checking your session…</p>
          </section>
        ) : user ? (
          <Checker corpus={CORPUS} />
        ) : (
          <LoginScreen institution={institution} onSignedIn={setUser} />
        )}
      </main>

      <footer className="page-footer">
        <span className="page-footer__institution">{institution} · Academic Policy Office</span>
        <span>Every claim is matched against the bundled policies in your browser.</span>
      </footer>
    </>
  );
}
