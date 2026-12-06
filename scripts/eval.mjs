#!/usr/bin/env node
// Score the checker against the labelled practice answers.
//
//   node scripts/eval.mjs            summary + misses
//   node scripts/eval.mjs --quiet    summary only
import { readFileSync } from 'node:fs';
import { createChecker } from '../src/lib/engine.js';
import { loadPractice, scoreLabels, PRACTICE_ROOT } from './lib/labels.mjs';

const policies = JSON.parse(readFileSync('data/policies.json', 'utf8'));
const amendments = JSON.parse(readFileSync('data/amendments.json', 'utf8'));
const checker = createChecker(policies, amendments);
const quiet = process.argv.includes('--quiet');

const report = scoreLabels(checker, loadPractice(PRACTICE_ROOT));

console.log(`pack      ${PRACTICE_ROOT}`);
console.log(`claims    ${report.total}`);
console.log(`accurate  ${report.right} (${report.accuracy}%)`);
console.log('');
for (const [bucket, row] of Object.entries(report.byError)) {
  console.log(`  ${bucket.padEnd(13)} ${String(row.right).padStart(3)}/${String(row.total).padEnd(3)} ${row.accuracy}%`);
}

if (report.wrongRefs.length) {
  console.log(`\nright verdict, wrong clause ${report.wrongRefs.length}`);
  if (!quiet) {
    for (const row of report.wrongRefs) console.log(`  ${row.id} want ${row.want} got ${row.got}`);
  }
}

if (report.misses.length) {
  console.log(`\nmisses ${report.misses.length}`);
  if (!quiet) {
    for (const miss of report.misses) {
      console.log(`  ${miss.id}  want ${miss.want} got ${miss.got}  [${miss.error}]  picked ${miss.picked}  score ${miss.score}`);
      console.log(`     ${miss.claim}`);
      console.log(`     -> ${miss.reason}`);
    }
  }
}
