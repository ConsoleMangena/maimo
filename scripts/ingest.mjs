#!/usr/bin/env node
// Turn a plain-text policy export into corpus JSON, using the same parser the
// browser uploader uses.
//
//   node scripts/ingest.mjs policy.txt --document AR --title "Academic Regulations" \
//        --effective 2019-01-01 --out data/policies.json
//
//   node scripts/ingest.mjs register.txt --document AR --amendments \
//        --register "Amendments Register, item 1 (2022)" --effective 2022-08-01 \
//        --out data/amendments.json
//
// Close the PDF text export first (pdftotext -layout), then run this per document.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';
import { parseClauses, parseAmendments } from '../src/lib/parse.js';

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith('--'));

if (!file) {
  console.error('usage: node scripts/ingest.mjs <file.txt> --document <ID> [--title <name>] [--amendments] [--out <json>]');
  process.exit(1);
}

function flag(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const documentId = flag('document', 'DOC');
const documentTitle = flag('title', basename(file).replace(/\.[^.]+$/, ''));
const effectiveFrom = flag('effective', '1970-01-01');
const out = flag('out', null);
const isAmendments = args.includes('--amendments');
const register = flag('register', documentTitle);

const text = readFileSync(file, 'utf8');
const parsed = isAmendments ? parseAmendments(text) : parseClauses(text);

if (parsed.length === 0) {
  console.error(`No numbered ${isAmendments ? 'amendments' : 'clauses'} found in ${file}.`);
  process.exit(1);
}

if (!out) {
  console.log(JSON.stringify(parsed, null, 2));
  console.error(`\n${parsed.length} items parsed. Pass --out <file> to write them into the corpus.`);
  process.exit(0);
}

const existing = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;

if (isAmendments) {
  const base = existing ?? { register, amendments: [] };
  base.amendments = base.amendments ?? [];
  for (const item of parsed) {
    const entry = {
      id: `${documentId}-${item.number}-amd`,
      register,
      clause_ref: `${documentId}-${item.number}`,
      effective_from: effectiveFrom,
      text: item.text,
    };
    const at = base.amendments.findIndex((existingItem) => existingItem.clause_ref === entry.clause_ref);
    if (at >= 0) base.amendments[at] = entry;
    else base.amendments.push(entry);
  }
  writeFileSync(out, `${JSON.stringify(base, null, 2)}\n`);
  console.error(`Wrote ${base.amendments.length} amendments to ${out}`);
} else {
  const base = existing ?? { institution: 'University', documents: [], clauses: [] };
  base.documents = base.documents ?? [];
  if (!base.documents.some((doc) => doc.id === documentId)) {
    base.documents.push({ id: documentId, title: documentTitle, version: flag('version', '') });
  }
  base.clauses = base.clauses ?? [];
  for (const clause of parsed) {
    const entry = {
      id: `${documentId}-${clause.number}`,
      document: documentId,
      clause: clause.number,
      title: clause.title,
      effective_from: effectiveFrom,
      text: clause.body.trim(),
    };
    const at = base.clauses.findIndex((existingClause) => existingClause.id === entry.id);
    if (at >= 0) base.clauses[at] = entry;
    else base.clauses.push(entry);
  }
  writeFileSync(out, `${JSON.stringify(base, null, 2)}\n`);
  console.error(`Wrote ${base.clauses.length} clauses to ${out}`);
}
