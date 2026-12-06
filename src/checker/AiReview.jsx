import { useEffect, useState } from 'react';
import { reviewClaims, ApiError } from '../lib/caimex.js';
import { agentLabel } from '../lib/settings.js';

/**
 * Asks CAIMEX to audit the verdicts we produced. One request for the whole
 * answer, and it only sees the clauses we chose, so it cannot reach for an
 * older amendment on its own.
 */
export default function AiReview({ claims, config }) {
  const [state, setState] = useState('idle');
  const [review, setReview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setState('idle');
    setReview(null);
    setError(null);
  }, [claims]);

  async function run() {
    setState('loading');
    setError(null);
    try {
      setReview(await reviewClaims(claims, config));
      setState('done');
    } catch (problem) {
      const status = problem instanceof ApiError && problem.status ? `HTTP ${problem.status} · ` : '';
      setError(`${status}${problem.message}`);
      setState('error');
    }
  }

  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  const rows = review?.rows ?? [];
  const disagree = rows.filter((row) => !row.agree);

  return (
    <section className="ai-review">
      <div className="ai-review__head">
        <strong>CAIMEX AI</strong>
        <span className="hint">{agentLabel(config)} · reviews the verdicts above</span>
      </div>

      {state === 'idle' && (
        <div className="ai-review__row">
          <button type="button" className="button button--ghost button--small" onClick={run}>
            Review with CAIMEX
          </button>
          <span className="hint">One request for all {claims.length} claims.</span>
        </div>
      )}

      {state === 'loading' && <p className="hint">CAIMEX is reviewing the verdicts…</p>}

      {state === 'error' && (
        <>
          <p className="hint hint--error">{error}</p>
          <p className="hint">
            The checker itself needs no credit. The AI review runs on the workspace key, so a
            balance error only disables this panel.
          </p>
        </>
      )}

      {state === 'done' && review && (
        <>
          {rows.length > 0 && (
            <p className="ai-review__summary">
              Agrees with <strong>{rows.length - disagree.length}</strong> of{' '}
              <strong>{rows.length}</strong> verdicts.
              {review.meta ? <span className="hint"> · {review.meta}</span> : null}
              {review.cost ? <span className="hint"> · ${Number(review.cost).toFixed(6)}</span> : null}
            </p>
          )}

          {disagree.length > 0 && (
            <ul className="ai-review__list">
              {disagree.map((row) => (
                <li key={row.id}>
                  <span className="ai-review__claim">{byId.get(row.id)?.claim ?? row.id}</span>
                  {row.note && <span className="ai-review__note">{row.note}</span>}
                </li>
              ))}
            </ul>
          )}

          {rows.length > 0 && disagree.length === 0 && (
            <p className="hint">No disagreements raised. The quotes above are what it checked.</p>
          )}

          {!rows.length && review.raw && (
            <p className="ai-review__raw">{review.raw}</p>
          )}
        </>
      )}
    </section>
  );
}
