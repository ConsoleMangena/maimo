import { useMemo, useState } from 'react';
import { createChecker } from '../lib/engine.js';
import { SAMPLE_ANSWER } from '../lib/samples.js';
import { loadAgentConfig } from '../lib/settings.js';
import ClaimCard from './ClaimCard.jsx';
import PolicyUploader from './PolicyUploader.jsx';
import AiReview from './AiReview.jsx';
import PolicyManager from './PolicyManager.jsx';
import AgentSettings from './AgentSettings.jsx';

export default function Checker({ corpus, onCorpusChange, onReset }) {
  const checker = useMemo(() => createChecker(corpus.policies, corpus.amendments), [corpus]);
  const [agent, setAgent] = useState(loadAgentConfig);
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);

  function applyCorpus(next) {
    onCorpusChange(next);
    setResult(null);
  }

  function resetCorpus() {
    onReset();
    setResult(null);
  }

  function check(event) {
    event?.preventDefault();
    const answer = text.trim();
    if (!answer) return;
    setResult(checker.check(answer));
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) check(event);
  }

  return (
    <>
      <PolicyUploader corpus={corpus} onLoad={applyCorpus} onReset={resetCorpus} />
      <PolicyManager corpus={corpus} onCorpusChange={applyCorpus} />
      <AgentSettings config={agent} onChange={setAgent} />

      <form className="checker" onSubmit={check}>
        <label className="checker__label" htmlFor="answer">
          Paste an AI-written answer
        </label>
        <textarea
          id="answer"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={7}
          placeholder="Example: Late work is penalised 5% per working day, capped at 20%…"
          spellCheck="false"
        />
        <div className="checker__actions">
          <span className="hint">⌘/Ctrl + Enter to check</span>
          <div className="checker__buttons">
            <button
              type="button"
              className="button button--ghost"
              onClick={() => {
                setText(SAMPLE_ANSWER);
                setResult(checker.check(SAMPLE_ANSWER));
              }}
            >
              Load sample answer
            </button>
            <button type="submit" className="button button--primary" disabled={!text.trim()}>
              Check claims
            </button>
          </div>
        </div>
      </form>

      {result ? (
        <section className="results" aria-live="polite">
          <div className="results__summary">
            <strong>{result.summary.total}</strong> claim{result.summary.total === 1 ? '' : 's'} ·{' '}
            <span className="count count--true">{result.summary.true} TRUE</span> ·{' '}
            <span className="count count--false">{result.summary.false} FALSE</span>
            <span className="hint"> · checked against {result.stats.clauses} clauses</span>
          </div>

          {result.claims.length === 0 && (
            <p className="hint">No claims found — paste at least one full sentence.</p>
          )}

          <ol className="claim-list">
            {result.claims.map((claim) => (
              <li key={claim.id}>
                <ClaimCard claim={claim} />
              </li>
            ))}
          </ol>

          {result.claims.length > 0 && <AiReview claims={result.claims} config={agent} />}
        </section>
      ) : (
        <section className="results results--empty">
          <p>
            Every claim is marked TRUE or FALSE, with the clause that proves it. The checker
            also knows the amendments register, so a claim repeating a superseded rule comes
            back FALSE.
          </p>
        </section>
      )}
    </>
  );
}
