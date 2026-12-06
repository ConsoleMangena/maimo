import { useEffect, useState } from 'react';
import Checker from './checker/Checker.jsx';
import samplePolicies from '../data/policies.json';
import sampleAmendments from '../data/amendments.json';
import { clearStored, loadStored, saveStored } from './lib/storage.js';
import { stats } from './lib/corpus.js';

const SAMPLE_CORPUS = {
  policies: samplePolicies,
  amendments: sampleAmendments,
  source: 'sample',
  files: [],
};

export default function App() {
  const [corpus, setCorpus] = useState(() => loadStored() ?? SAMPLE_CORPUS);
  const counts = stats(corpus);
  const institution = corpus?.policies?.institution || 'University';

  useEffect(() => {
    document.title = `${institution} — Hallucination Hunt`;
  }, [institution]);

  function applyCorpus(next) {
    setCorpus(next);
    saveStored(next);
  }

  function resetCorpus() {
    clearStored();
    setCorpus(SAMPLE_CORPUS);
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
            <span className="masthead__chip">Policy compliance desk</span>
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
        <Checker corpus={corpus} onCorpusChange={applyCorpus} onReset={resetCorpus} />
      </main>

      <footer className="page-footer">
        <span className="page-footer__institution">{institution} · Academic Policy Office</span>
        <span>Documents are parsed and matched in your browser. Nothing is uploaded.</span>
      </footer>
    </>
  );
}
