import { useMemo, useState } from 'react';
import { createChecker } from '../lib/engine.js';
import { EXAMPLES } from '../lib/samples.js';
import { loadAgentConfig } from '../lib/settings.js';
import ClaimCard from './ClaimCard.jsx';
import AiReview from './AiReview.jsx';
import AgentSettings from './AgentSettings.jsx';
import CopyButton from './CopyButton.jsx';

/**
 * The policy set is bundled, so there is nothing to upload or edit: the page
 * only takes an answer and judges it against the pack.
 */

// Four bubbles is what fits on one line; the rest hide behind the reveal button.
const VISIBLE_EXAMPLES = 4;

export default function Checker({ corpus }) {
  const checker = useMemo(() => createChecker(corpus.policies, corpus.amendments), [corpus]);
  const [agent, setAgent] = useState(loadAgentConfig);
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [showFix, setShowFix] = useState(false);

  const hidden = Math.max(0, EXAMPLES.length - VISIBLE_EXAMPLES);
  const examples = showAll ? EXAMPLES : EXAMPLES.slice(0, VISIBLE_EXAMPLES);

  function check(event) {
    event?.preventDefault();
    const answer = text.trim();
    if (!answer) return;
    setResult(checker.check(answer));
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) check(event);
  }

  function useExample(example) {
    setText(example.text);
    setResult(checker.check(example.text));
  }

  return (
    <>
      <AgentSettings config={agent} onChange={setAgent} />

      <form className="checker" onSubmit={check}>
        <label className="checker__label" htmlFor="answer">
          Paste an AI-written answer
        </label>
        <div className="examples">
          <span className="examples__label">Or tap an example</span>
          <div className="examples__row">
            {examples.map((example) => (
              <button
                key={example.label}
                type="button"
                className="example"
                onClick={() => useExample(example)}
                title="Fills the box and checks it"
              >
                {example.label}
              </button>
            ))}
            {hidden > 0 && (
              <button
                type="button"
                className="example example--reveal"
                onClick={() => setShowAll((open) => !open)}
                aria-expanded={showAll}
              >
                {showAll ? 'Show fewer' : `Show ${hidden} more`}
              </button>
            )}
          </div>
        </div>
        <textarea
          id="answer"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={7}
          placeholder="Example: Remaining tuition must be settled by the end of week eight of the semester…"
          spellCheck="false"
        />
        <div className="checker__actions">
          <span className="hint">⌘/Ctrl + Enter to check</span>
          <div className="checker__buttons">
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

          {result.summary.false > 0 && (
            <div className="results__fix">
              <button
                type="button"
                className="button button--primary button--small"
                onClick={() => setShowFix((value) => !value)}
                aria-expanded={showFix}
              >
                {showFix ? 'Hide corrected answer' : 'Correct the answer'}
              </button>
              <span className="hint">
                Replaces every FALSE claim with the clause sentence, keeps the TRUE ones.
              </span>

              {showFix && (
                <div className="fix">
                  <pre className="fix__answer">
                    {result.claims
                      .map((claim) =>
                        claim.verdict === 'TRUE' ? claim.claim : claim.correction ?? null,
                      )
                      .filter(Boolean)
                      .join('\n')}
                  </pre>
                  <CopyButton
                    label="Copy corrected answer"
                    text={result.claims
                      .map((claim) =>
                        claim.verdict === 'TRUE' ? claim.claim : claim.correction ?? null,
                      )
                      .filter(Boolean)
                      .join('\n')}
                  />
                </div>
              )}
            </div>
          )}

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
