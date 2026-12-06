const CONFIDENCE_LABEL = {
  high: 'strong match',
  medium: 'probable match',
  low: 'weak match',
};

export default function ClaimCard({ claim }) {
  const isTrue = claim.verdict === 'TRUE';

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
    </article>
  );
}
