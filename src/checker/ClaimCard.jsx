import { useState } from 'react';
import CopyButton from './CopyButton.jsx';

const CONFIDENCE_LABEL = {
  high: 'strong match',
  medium: 'probable match',
  low: 'weak match',
};

export default function ClaimCard({ claim }) {
  const isTrue = claim.verdict === 'TRUE';
  const [open, setOpen] = useState(false);

  return (
    <article className={`claim-card claim-card--${isTrue ? 'true' : 'false'}`}>
      <div className="claim-card__head">
        <span className={`badge badge--${isTrue ? 'true' : 'false'}`}>{claim.verdict}</span>
        <p className="claim-card__text">{claim.claim}</p>
      </div>

      <p className="claim-card__meta">
        <span className="clause-chip">
          {claim.reference ? `${claim.reference.document} ${claim.reference.clause}` : 'no clause'}
        </span>
        {claim.reference?.amendedBy && (
          <span className="amendment-chip">as amended · {claim.reference.amendedBy}</span>
        )}
        {claim.nearest && <span className="nearest-chip">nearest clause, no support</span>}
        <span className="confidence" data-level={claim.confidence}>
          {CONFIDENCE_LABEL[claim.confidence] ?? claim.confidence}
        </span>
      </p>

      {claim.quote && <blockquote className="claim-card__quote">{claim.quote}</blockquote>}

      {!isTrue && <p className="claim-card__reason">{claim.reason}</p>}

      {!isTrue && (
        <div className="claim-card__fix">
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
          >
            {open ? 'Hide correction' : 'Correct this claim'}
          </button>

          {open &&
            (claim.correction ? (
              <div className="fix">
                <p className="fix__text">{claim.correction}</p>
                <CopyButton text={claim.correction} label="Copy correction" />
              </div>
            ) : (
              <p className="hint">
                No clause supports this claim, so there is nothing to correct it to — delete it
                from the answer instead.
              </p>
            ))}
        </div>
      )}
    </article>
  );
}
