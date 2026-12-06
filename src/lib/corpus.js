// Corpus editing. Pure functions: they clone, validate, and return a new corpus,
// so React state stays predictable and the rules are testable in Node.

const CUSTOM = 'custom';

const clone = (value) =>
  typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));

function withCorpus(corpus) {
  const next = clone({
    policies: corpus?.policies ?? { documents: [], clauses: [] },
    amendments: corpus?.amendments ?? { amendments: [] },
    files: corpus?.files ?? [],
  });
  next.policies.documents = next.policies.documents ?? [];
  next.policies.clauses = next.policies.clauses ?? [];
  next.amendments.amendments = next.amendments.amendments ?? [];
  next.source = CUSTOM;
  return next;
}

const fail = (error) => ({ ok: false, error });

function validateClause({ clause, text }) {
  if (!String(clause ?? '').trim()) return 'A clause number is required.';
  if (!/^\d+(?:\.\d+)*$/.test(String(clause).trim())) return 'Clause numbers look like 4 or 4.2.';
  if (String(text ?? '').trim().length < 10) return 'Clause text is too short to check against.';
  return null;
}

function clash(clauses, documentId, number, ignoreId = null) {
  return clauses.some(
    (item) =>
      item.document === documentId &&
      item.clause === number &&
      item.id !== ignoreId,
  );
}

export function stats(corpus) {
  return {
    documents: corpus?.policies?.documents?.length ?? 0,
    clauses: corpus?.policies?.clauses?.length ?? 0,
    amendments: corpus?.amendments?.amendments?.length ?? 0,
  };
}

export function setInstitution(corpus, name) {
  const value = String(name ?? '').trim();
  if (value.length < 2) return fail('Enter the institution name.');
  const next = withCorpus(corpus);
  next.policies.institution = value;
  return { ok: true, corpus: next };
}

export function addClause(corpus, input) {
  const problem = validateClause(input);
  if (problem) return fail(problem);

  const next = withCorpus(corpus);
  const number = String(input.clause).trim();
  const documentId = String(input.documentId ?? '').trim() || 'DOC';

  if (!next.policies.documents.some((doc) => doc.id === documentId)) {
    next.policies.documents.push({
      id: documentId,
      title: String(input.documentTitle ?? documentId).trim() || documentId,
      version: '',
    });
  }
  if (clash(next.policies.clauses, documentId, number)) {
    return fail(`Clause ${number} already exists in that document.`);
  }

  next.policies.clauses.push({
    id: `${documentId}-${number}`,
    document: documentId,
    clause: number,
    title: String(input.title ?? '').trim(),
    effective_from: input.effectiveFrom || '1970-01-01',
    text: String(input.text).trim(),
  });
  return { ok: true, corpus: next };
}

export function updateClause(corpus, clauseId, patch) {
  const next = withCorpus(corpus);
  const target = next.policies.clauses.find((item) => item.id === clauseId);
  if (!target) return fail('That clause no longer exists.');

  const number = String(patch.clause ?? target.clause).trim();
  const problem = validateClause({ clause: number, text: patch.text ?? target.text });
  if (problem) return fail(problem);
  if (clash(next.policies.clauses, target.document, number, clauseId)) {
    return fail(`Clause ${number} already exists in that document.`);
  }

  const previousId = target.id;
  target.clause = number;
  target.title = String(patch.title ?? target.title ?? '').trim();
  target.text = String(patch.text ?? target.text).trim();
  target.id = `${target.document}-${number}`;

  // Keep amendments attached when the number changes.
  if (target.id !== previousId) {
    for (const amendment of next.amendments.amendments) {
      if (amendment.clause_ref === previousId) amendment.clause_ref = target.id;
    }
  }
  return { ok: true, corpus: next };
}

export function removeClause(corpus, clauseId) {
  const next = withCorpus(corpus);
  next.policies.clauses = next.policies.clauses.filter((item) => item.id !== clauseId);
  next.amendments.amendments = next.amendments.amendments.filter(
    (amendment) => amendment.clause_ref !== clauseId,
  );
  return { ok: true, corpus: next };
}

export function removeDocument(corpus, documentId) {
  const next = withCorpus(corpus);
  const doomed = new Set(
    next.policies.clauses.filter((item) => item.document === documentId).map((item) => item.id),
  );
  next.policies.documents = next.policies.documents.filter((doc) => doc.id !== documentId);
  next.policies.clauses = next.policies.clauses.filter((item) => item.document !== documentId);
  next.amendments.amendments = next.amendments.amendments.filter(
    (amendment) => !doomed.has(amendment.clause_ref),
  );
  return { ok: true, corpus: next };
}

export function upsertAmendment(corpus, input) {
  if (!input.clauseRef) return fail('Pick the clause this amendment replaces.');
  if (String(input.text ?? '').trim().length < 10) {
    return fail('Amendment text is too short.');
  }

  const next = withCorpus(corpus);
  const entry = {
    id: `${input.clauseRef}-amd`,
    register: String(input.register ?? '').trim() || 'Manual amendment',
    clause_ref: input.clauseRef,
    effective_from: input.effectiveFrom || '1970-01-01',
    text: String(input.text).trim(),
  };
  const at = next.amendments.amendments.findIndex((item) => item.clause_ref === entry.clause_ref);
  if (at >= 0) next.amendments.amendments[at] = entry;
  else next.amendments.amendments.push(entry);
  return { ok: true, corpus: next };
}

export function removeAmendment(corpus, clauseRef) {
  const next = withCorpus(corpus);
  next.amendments.amendments = next.amendments.amendments.filter(
    (amendment) => amendment.clause_ref !== clauseRef,
  );
  return { ok: true, corpus: next };
}
