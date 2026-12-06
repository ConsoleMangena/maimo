// Assertions for the deterministic checker, plus a score against the labelled
// practice pack. Run: node scripts/test-engine.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createChecker } from '../src/lib/engine.js';
import { loadPractice, scoreLabels } from './lib/labels.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
process.chdir(root);

const policies = JSON.parse(readFileSync('data/policies.json', 'utf8'));
const amendments = JSON.parse(readFileSync('data/amendments.json', 'utf8'));
const checker = createChecker(policies, amendments);

// [claim, expected verdict, expected clause number or null when it does not matter]
const cases = [
  // supported, straight out of the policy
  ['Withdrawing during the first four weeks of the semester earns a 75% tuition refund.', 'TRUE', '2.8'],
  ['Remaining tuition must be settled by the end of week eight of the semester.', 'TRUE', '2.5'],
  ['Bursary holders must maintain an average mark of at least 55%.', 'TRUE', '12.6'],
  ['A payment plan may spread the balance over no more than three instalments.', 'TRUE', '2.11'],
  // amendments win: 9.4 says 12 characters, A7 replaced it with 14
  ['Passwords for University accounts must be at least 14 characters long.', 'TRUE', '9.4'],
  ['CCTV recordings are kept for 14 days unless needed for an investigation (Section 10.8).', 'TRUE', '10.8'],
  // the pre-amendment wording is the error
  ['Passwords must be at least 12 characters long.', 'FALSE', '9.4'],
  ["Registration is only confirmed once 50% of the semester's tuition has been paid.", 'FALSE', '2.4'],
  // wrong number, wrong time, wrong date, wrong money
  ['Candidates arriving more than 30 minutes after the start of an examination are not admitted.', 'FALSE', '3.6'],
  ['Candidates cannot leave during the first 90 minutes of an exam.', 'FALSE', '3.7'],
  ['The campus clinic closes at 18:00 on weekdays.', 'FALSE', '13.6'],
  ['Bursary applications open on 15 January.', 'FALSE', '12.4'],
  ['Emergency grants of up to USD 300 may be awarded once a year.', 'FALSE', '12.8'],
  // right rule, wrong section
  ['Withdrawing during the first four weeks of the semester earns a 75% tuition refund (Section 2.5).', 'FALSE', '2.8'],
  ['Staff take data protection training every two years (Section 10.6).', 'FALSE', '10.11'],
  // invented: no clause supports it
  ['Students may be represented by a lawyer at an appeal hearing.', 'FALSE', null],
];

let failures = 0;

for (const [answer, expectedVerdict, expectedClause] of cases) {
  const { claims } = checker.check(answer);
  const first = claims[0];
  const okVerdict = first?.verdict === expectedVerdict;
  const okClause = expectedClause === null || first?.reference?.clause === expectedClause;
  const pass = okVerdict && okClause;
  if (!pass) failures += 1;
  const got = first ? `${first.verdict} · ${first.reference?.clause ?? 'no clause'}` : 'no claim';
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${answer.slice(0, 74)}${answer.length > 74 ? '…' : ''}${
      pass ? '' : `\n      expected ${expectedVerdict}${expectedClause ? ` · ${expectedClause}` : ''}, got ${got}`
    }`,
  );
}

// The pack is the real test: 20 answers, 84 labelled claims.
const report = scoreLabels(checker, loadPractice(join(root, 'data/Hallucination-Hunt/Stage1-Tertiary-Hallucination-Hunt')));
const GATE = 95;
const packPass = report.accuracy >= GATE;
if (!packPass) failures += 1;
console.log(
  `${packPass ? 'PASS' : 'FAIL'}  practice pack ${report.right}/${report.total} labelled claims (${report.accuracy}%, gate ${GATE}%)`,
);
for (const [bucket, row] of Object.entries(report.byError)) {
  console.log(`      ${bucket.padEnd(13)} ${row.right}/${row.total} ${row.accuracy}%`);
}

if (failures) {
  console.error(`\n${failures} engine check(s) failed`);
  process.exit(1);
}
console.log(`\nALL PASS · engine checks · ${cases.length} cases · pack ${report.accuracy}%`);
