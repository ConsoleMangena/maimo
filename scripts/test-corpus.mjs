// Assertions for corpus editing used by the Manage policies panel.
import { setInstitution, addClause, updateClause, removeClause, removeDocument, upsertAmendment, removeAmendment, stats } from '../src/lib/corpus.js';

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`);
}

const base = {
  source: 'sample',
  policies: {
    institution: 'Sample University',
    documents: [{ id: 'AR', title: 'Academic Regulations' }],
    clauses: [
      { id: 'AR-4.2', document: 'AR', clause: '4.2', title: 'Late submission', text: 'Penalty of 10% per day.' },
    ],
  },
  amendments: { amendments: [{ id: 'AR-4.2-amd', register: 'Item 1', clause_ref: 'AR-4.2', effective_from: '2022-01-01', text: 'Penalty of 20% per day.' }] },
};

const named = setInstitution(base, '  Ridgeway University  ');
check('institution trimmed', named.corpus.policies.institution, 'Ridgeway University');
check('institution marks custom', named.corpus.source, 'custom');
check('blank institution rejected', setInstitution(base, ' ').ok, false);

const added = addClause(base, { documentId: 'AR', clause: '6.1', title: 'Word limits', text: 'Essays must not exceed the word limit.' });
check('add clause ok', added.ok, true);
check('add clause count', stats(added.corpus).clauses, 2);
check('added marks custom', added.corpus.source, 'custom');
check('original untouched', base.policies.clauses.length, 1);

check('duplicate rejected', addClause(base, { documentId: 'AR', clause: '4.2', text: 'Another body of text here.' }).ok, false);
check('bad number rejected', addClause(base, { documentId: 'AR', clause: 'four.two', text: 'Another body of text here.' }).ok, false);
check('short text rejected', addClause(base, { documentId: 'AR', clause: '9.9', text: 'too short' }).ok, false);

const newDoc = addClause(base, { documentId: 'SC', documentTitle: 'Student Conduct', clause: '2.1', text: 'Plagiarism is academic misconduct.' });
check('new document created', stats(newDoc.corpus).documents, 2);

const updated = updateClause(base, 'AR-4.2', { clause: '4.3' });
check('renumber ok', updated.ok, true);
check('renumber id follows', updated.corpus.policies.clauses[0].id, 'AR-4.3');
check('renumber moves amendment', updated.corpus.amendments.amendments[0].clause_ref, 'AR-4.3');

const textEdit = updateClause(base, 'AR-4.2', { text: 'Penalty of 25% per day.' });
check('text edit keeps amendment', textEdit.corpus.amendments.amendments[0].clause_ref, 'AR-4.2');

check('clash on renumber rejected', updateClause(base, 'AR-4.2', { clause: '4.2', text: 'Penalty of 10% per day.' }).ok, true);

const removed = removeClause(base, 'AR-4.2');
check('remove clause', stats(removed.corpus).clauses, 0);
check('remove clause drops amendment', stats(removed.corpus).amendments, 0);

check('remove document', stats(removeDocument(base, 'AR').corpus).clauses, 0);

const amended = upsertAmendment(base, { clauseRef: 'AR-4.2', register: 'Item 9', effectiveFrom: '2024-01-01', text: 'Penalty of 30% per day, no exceptions.' });
check('amendment replaced not duplicated', stats(amended.corpus).amendments, 1);
check('amendment register updated', amended.corpus.amendments.amendments[0].register, 'Item 9');
check('amendment needs a clause', upsertAmendment(base, { clauseRef: '', text: 'Penalty of 30% per day, no exceptions.' }).ok, false);
check('remove amendment', stats(removeAmendment(base, 'AR-4.2').corpus).amendments, 0);

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} · corpus checks`);
process.exit(failures === 0 ? 0 : 1);
