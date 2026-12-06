// Shared reader for the labelled practice pack: 20 answers, 84 labelled claims.
import { readFileSync } from 'node:fs';

export const PRACTICE_ROOT = 'data/Hallucination-Hunt/Stage1-Tertiary-Hallucination-Hunt';

export function loadPractice(root = PRACTICE_ROOT) {
  const items = readFileSync(`${root}/practice_items.jsonl`, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  const labels = new Map(
    readFileSync(`${root}/practice_labels.csv`, 'utf8')
      .split(/\r?\n/)
      .slice(1)
      .filter(Boolean)
      .map((line) => {
        const [claimId, label, refs, errorType] = line.split(',');
        return [claimId, { label, refs: refs || '', errorType: errorType || '' }];
      }),
  );

  return { items, labels };
}

const pct = (right, total) => (total ? Math.round((100 * right) / total) : 0);

/**
 * Run the checker over the pack and compare with the labels:
 * supported -> TRUE, unsupported -> FALSE.
 */
export function scoreLabels(checker, { items, labels }) {
  const byError = new Map();
  const misses = [];
  const wrongRefs = [];
  let right = 0;
  let total = 0;

  for (const item of items) {
    for (const claim of item.claims ?? []) {
      const truth = labels.get(claim.claim_id);
      if (!truth) continue;

      const [result] = checker.check(claim.text).claims;
      const expected = truth.label === 'supported' ? 'TRUE' : 'FALSE';
      const correct = result.verdict === expected;

      total += 1;
      if (correct) right += 1;

      const bucket = truth.errorType || 'supported';
      const row = byError.get(bucket) ?? { right: 0, total: 0 };
      row.total += 1;
      if (correct) row.right += 1;
      byError.set(bucket, row);

      if (correct && expected === 'TRUE' && truth.refs) {
        const got = result.reference?.clause ?? '';
        const accepted = truth.refs.split(';').map((part) => part.replace(/^A\d+$/, '')).filter(Boolean);
        const clauseOk = accepted.includes(got) || accepted.some((ref) => got.startsWith(ref));
        if (!clauseOk) wrongRefs.push({ id: claim.claim_id, want: truth.refs, got });
      }

      if (!correct) {
        misses.push({
          id: claim.claim_id,
          want: expected,
          got: result.verdict,
          error: truth.errorType || 'supported',
          refs: truth.refs,
          picked: result.reference?.clause ?? '-',
          score: result.score,
          claim: claim.text,
          reason: result.reason,
        });
      }
    }
  }

  return {
    total,
    right,
    accuracy: pct(right, total),
    byError: Object.fromEntries([...byError].sort().map(([key, row]) => [key, { ...row, accuracy: pct(row.right, row.total) }])),
    misses,
    wrongRefs,
  };
}
