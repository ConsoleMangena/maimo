// Assertions for the deterministic checker. Run: node scripts/test-engine.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createChecker } from '../src/lib/engine.js';
import { splitClaims } from '../src/lib/text.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const policies = JSON.parse(readFileSync(join(root, 'data/policies.json'), 'utf8'));
const amendments = JSON.parse(readFileSync(join(root, 'data/amendments.json'), 'utf8'));
const checker = createChecker(policies, amendments);

const cases = [
  // [answer, expected verdict, expected clause number or null]
  ['Late submissions are penalised 10% of the total mark for each working day, up to a maximum of 50%.\nLate work more than three working days late scores zero.', 'TRUE', '4.2'],
  ['Late submissions lose 5% per day, up to a maximum of 20%.', 'FALSE', '4.2'],
  ['Work submitted more than five working days late receives a mark of zero.', 'FALSE', '4.2'],
  ['Special consideration must be applied for within five working days.', 'TRUE', '3.4'],
  ['Applications for special consideration must be made within three working days.', 'FALSE', '3.4'],
  ['A student may appeal an assessment outcome within 20 working days of results being published.', 'TRUE', '7.2'],
  ['Students may appeal an assessment outcome within 30 days.', 'FALSE', '7.2'],
  ['A failed module may be resit once and the mark is capped at 40%.', 'TRUE', '11.3'],
  ['Plagiarism is not treated as academic misconduct.', 'FALSE', '9.1'],
  ['A full-time student may enrol in a maximum of 150 credits per academic year.', 'TRUE', '13.1'],
  ['A full-time student may enrol in a maximum of 120 credits per academic year.', 'FALSE', '13.1'],
  ['Essays over the word limit lose 10% of the awarded mark for every 500 words.', 'TRUE', '6.1'],
  ['Research students must meet their supervisory panel every month and report progress every six months.', 'TRUE', '2.5'],
  ['Word limits do not apply to assessed essays.', 'FALSE', '6.1'],
  ['A part-time student may enrol in 120 credits per academic year.', 'FALSE', '13.1'],
  ['Resits are unlimited.', 'FALSE', '11.3'],
  // A shared number is not evidence: this must not match the appeals clause.
  ['Undergraduate students may borrow up to 20 items at a time.', 'FALSE', null],
];

let failures = 0;
for (const [answer, expectedVerdict, expectedClause] of cases) {
  const { claims } = checker.check(answer);
  const first = claims[0];
  const okVerdict = first?.verdict === expectedVerdict;
  const okClause = expectedClause === null || first?.reference?.clause === expectedClause;
  const pass = okVerdict && okClause;
  if (!pass) failures += 1;
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${expectedVerdict}/${expectedClause ?? '-'}  got ${first?.verdict}/${first?.reference?.clause ?? '-'}  ` +
      `score=${first?.score}  ${pass ? '' : `<- ${first?.reason ?? 'no claim'}`}`,
  );
  console.log(`      "${first?.claim}"`);
}

// Splitting behaviour
const split = splitClaims('Late work loses 5% per day. The penalty is capped at 20%.\n- A resit is capped at 40%.');
const splitOk = split.length === 3;
if (!splitOk) failures += 1;
console.log(`${splitOk ? 'PASS' : 'FAIL'}  split -> ${split.length} claims: ${JSON.stringify(split)}`);

// Unsupported claim is FALSE and flagged as nearest, not proof
const unsupported = checker.check('The library opens at 8am on weekdays.').claims[0];
const unsupportedOk = unsupported?.verdict === 'FALSE' && unsupported?.nearest === true;
if (!unsupportedOk) failures += 1;
console.log(`${unsupportedOk ? 'PASS' : 'FAIL'}  unsupported -> ${unsupported?.verdict} nearest=${unsupported?.nearest} (${unsupported?.reason})`);

// Amendment is attributed, not silently applied
const amendment = checker.check('Late submissions lose 5% per day, up to a maximum of 20%.').claims[0];
const amendmentOk = amendment?.reference?.amendedBy !== null && /amendment/i.test(amendment?.reference?.amendedBy ?? '');
if (!amendmentOk) failures += 1;
console.log(`${amendmentOk ? 'PASS' : 'FAIL'}  amendment attribution -> ${amendment?.reference?.amendedBy}`);

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} · ${cases.length + 3} checks · corpus ${JSON.stringify(checker.corpus.stats)}`);
process.exit(failures === 0 ? 0 : 1);
