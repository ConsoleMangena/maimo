// Assertions for the clause parser shared by the uploader and scripts/ingest.mjs.
import { parseClauses, parseAmendments, cleanText } from '../src/lib/parse.js';

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`);
}

const wrapped = `ACADEMIC REGULATIONS 2019

4.2 Late submission
Work submitted after the published deadline is subject to a penalty of 5% of the total
available mark per working day, up to a maximum of 20%.

6.1 Word limits
Assessed essays must not exceed the published word limit.

Page 4`;

const clauses = parseClauses(wrapped);
check('clause count', clauses.length, 2);
check('clause numbers', clauses.map((c) => c.number), ['4.2', '6.1']);
check('heading captured', clauses[0].title, 'Late submission');
check('wrapped lines joined', clauses[0].body.includes('total available mark per working day'), true);
check('page footer dropped', JSON.stringify(clauses).includes('Page 4'), false);

check('heading-only file yields no clauses', parseClauses('Introduction\nSome prose without numbers.').length, 0);

const hyphenated = `7.3 Hand-in rules\nThe deadline is the published one. Late sub-\nmission is not accepted.`;
check('hyphenated break repaired', parseClauses(hyphenated)[0].body.includes('submission is not accepted'), true);

const register = `AMENDMENTS REGISTER 2022

4.2 The penalty is now 10% of the total available mark per working day, up to a maximum
of 50%.

6.1 The word limit is unchanged at 5,000 words.`;

const amendments = parseAmendments(register);
check('amendment count', amendments.length, 2);
check('amendment numbers', amendments.map((a) => a.number), ['4.2', '6.1']);
check('amendment joined', amendments[0].text.includes('up to a maximum of 50%'), true);

check('cleanText keeps blank lines out', cleanText('a\n\n\nb').split('\n').length, 2);

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} · parser checks`);
process.exit(failures === 0 ? 0 : 1);
