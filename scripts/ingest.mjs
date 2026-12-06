#!/usr/bin/env node
// Build the corpus JSON from the Stage 1 pack: 14 policy markdown files plus the
// Amendments Register.
//
//   node scripts/ingest.mjs
//
// A clause is either a numbered section (`## 2.5 Hours`) or a bold statement
// (`**2.5** text`). A register item becomes an extra version of the clause it
// edits, with the wording already substituted, so the app keeps its single rule:
// the newest version wins and a claim quoting an older one is FALSE.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'data/Hallucination-Hunt/Stage1-Tertiary-Hallucination-Hunt';
const TEXT_DIR = join(ROOT, 'policies_text');
const REGISTER_FILE = '99_amendments_register_2026.md';
const OUT_POLICIES = 'data/policies.json';
const OUT_AMENDMENTS = 'data/amendments.json';

const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
};

const pad = (value) => String(value).padStart(2, '0');

/** "1 March 2026" -> "2026-03-01" */
function isoDate(text) {
  const match = String(text).match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!match) return null;
  const month = MONTHS[match[2].toLowerCase()];
  if (!month) return null;
  return `${match[3]}-${pad(month)}-${pad(Number(match[1]))}`;
}

const clean = (line) =>
  line
    .replace(/^\s*[-*]\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** One policy file -> one document and its clauses. */
function parsePolicy(file) {
  const code = file.match(/^\d+_([A-Z]{2,4})_/)?.[1] ?? file.slice(0, 3).toUpperCase();
  const source = readFileSync(join(TEXT_DIR, file), 'utf8');
  const lines = source.split(/\r?\n/);

  const heading = lines.find((line) => line.startsWith('# ')) ?? '';
  const title = heading.replace(/^#\s*/, '').split('—').pop().trim();
  const approved = source.match(/Approved by Senate:\s*([^\n·]+)/i)?.[1] ?? '';
  const effective = isoDate(approved) ?? '1970-01-01';

  const clauses = [];
  let current = null;

  for (const line of lines) {
    const section = line.match(/^##\s+(\d+(?:\.\d+)+)\s+(.+?)\s*$/);
    if (section) {
      current = { number: section[1], title: section[2].trim(), body: [] };
      clauses.push(current);
      continue;
    }
    if (/^##\s+/.test(line)) {
      current = null; // "## Policy statements" and any other banner heading
      continue;
    }
    const statement = line.match(/^\*\*(\d+(?:\.\d+)+)\*\*\s*(.+)$/);
    if (statement) {
      current = { number: statement[1], title: '', body: [statement[2]] };
      clauses.push(current);
      continue;
    }
    if (!current) continue;
    if (!line.trim()) continue;
    current.body.push(clean(line));
  }

  return {
    code,
    title,
    effective,
    clauses: clauses
      .map((clause) => ({
        id: `${code}-${clause.number}`,
        document: code,
        clause: clause.number,
        title: clause.title,
        text: clause.body.join(' ').replace(/\s+/g, ' ').trim(),
      }))
      .filter((clause) => clause.text.length >= 10),
  };
}

/** Swap the quoted words inside one clause, once. */
function replaceWords(text, from, to) {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\w.])${escaped}(?![\\w.])`, 'i');
  if (pattern.test(text)) {
    const replaced = text.replace(pattern, to);
    if (replaced !== text) return replaced;
  }
  const at = text.toLowerCase().indexOf(from.toLowerCase());
  if (at === -1) return null;
  return text.slice(0, at) + to + text.slice(at + from.length);
}

const FILES = readdirSync(TEXT_DIR).filter((file) => file.endsWith('.md') && file !== REGISTER_FILE).sort();
const policies = FILES.map(parsePolicy);

const documents = policies.map((policy) => ({
  id: policy.code,
  title: policy.title,
  version: '2026',
}));

const clauses = policies.flatMap((policy) =>
  policy.clauses.map((clause) => ({ ...clause, effective_from: policy.effective })),
);

const byClause = new Map(clauses.map((clause) => [clause.clause, clause]));

const registerSource = readFileSync(join(TEXT_DIR, REGISTER_FILE), 'utf8');
const amendments = [];
const problems = [];

for (const line of registerSource.split(/\r?\n/)) {
  const item = line.match(/^\*\*(A\d+)\*\*\s*—\s*(.+)$/);
  if (!item) continue;

  const [, id, rest] = item;
  const target = rest.match(/clause\s+(\d+(?:\.\d+)*)/i)?.[1];
  const effective = isoDate(rest);
  const swap = rest.match(/the words\s+[“"'](.+?)[”"']\s+are replaced by\s+[“"'](.+?)[”"']/i);

  if (!target || !effective || !swap) {
    problems.push(`${id}: could not read the item`);
    continue;
  }

  const clause = byClause.get(target);
  if (!clause) {
    problems.push(`${id}: clause ${target} not found`);
    continue;
  }

  const text = replaceWords(clause.text, swap[1], swap[2]);
  if (!text) {
    problems.push(`${id}: "${swap[1]}" not found in clause ${target}`);
    continue;
  }

  amendments.push({
    id,
    register: `Amendments Register 2026 (${id})`,
    clause_ref: clause.id,
    effective_from: effective,
    text,
    note: `"${swap[1]}" replaced by "${swap[2]}"`,
  });
}

if (problems.length) {
  console.error('Problems:');
  for (const problem of problems) console.error(`  - ${problem}`);
}

const corpus = {
  institution: 'Mopane University',
  documents,
  clauses,
};

writeFileSync(OUT_POLICIES, `${JSON.stringify(corpus, null, 2)}\n`);
writeFileSync(
  OUT_AMENDMENTS,
  `${JSON.stringify({ register: 'Amendments Register 2026', amendments }, null, 2)}\n`,
);

console.log(`documents  ${documents.length}`);
console.log(`clauses    ${clauses.length}`);
console.log(`amendments ${amendments.length}`);
console.log(`wrote      ${OUT_POLICIES}, ${OUT_AMENDMENTS}`);
