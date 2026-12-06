import { useEffect, useState } from 'react';
import {
  addClause, updateClause, removeClause, removeDocument, upsertAmendment, removeAmendment, setInstitution, stats,
} from '../lib/corpus.js';

const emptyClause = { documentId: '', clause: '', title: '', text: '' };
const emptyAmendment = { clauseRef: '', register: '', effectiveFrom: '', text: '' };

export default function PolicyManager({ corpus, onCorpusChange }) {
  const documents = corpus?.policies?.documents ?? [];
  const clauses = corpus?.policies?.clauses ?? [];
  const amendments = corpus?.amendments?.amendments ?? [];
  const counts = stats(corpus);
  const today = new Date().toISOString().slice(0, 10);

  const [editing, setEditing] = useState(null); // clause id | 'new-clause' | 'amendment' | 'new-amendment'
  const [draft, setDraft] = useState(emptyClause);
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(null); // "clause:<id>" | "doc:<id>" | "amendment:<ref>"
  const [institution, setInstitutionDraft] = useState(corpus?.policies?.institution ?? '');

  useEffect(() => {
    setInstitutionDraft(corpus?.policies?.institution ?? '');
  }, [corpus?.policies?.institution]);

  function apply(result) {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError(null);
    onCorpusChange(result.corpus);
    return true;
  }

  function startEdit(clause) {
    setConfirming(null);
    setError(null);
    setEditing(clause.id);
    setDraft({ documentId: clause.document, clause: clause.clause, title: clause.title, text: clause.text });
  }

  function startNew() {
    setConfirming(null);
    setError(null);
    setEditing('new-clause');
    setDraft({ ...emptyClause, documentId: documents[0]?.id ?? '' });
  }

  function startAmendment(amendment) {
    setConfirming(null);
    setError(null);
    setEditing(amendment ? `amendment:${amendment.clause_ref}` : 'new-amendment');
    setDraft(
      amendment
        ? {
            clauseRef: amendment.clause_ref,
            register: amendment.register ?? '',
            effectiveFrom: amendment.effective_from ?? today,
            text: amendment.text ?? '',
          }
        : { ...emptyAmendment, effectiveFrom: today },
    );
  }

  function saveInstitution(event) {
    event.preventDefault();
    apply(setInstitution(corpus, institution));
  }

  function saveClause(event) {
    event.preventDefault();
    const payload = {
      documentId: draft.documentId || 'DOC',
      documentTitle: documents.find((doc) => doc.id === draft.documentId)?.title ?? draft.documentId,
      clause: draft.clause,
      title: draft.title,
      text: draft.text,
    };
    const result = editing === 'new-clause' ? addClause(corpus, payload) : updateClause(corpus, editing, payload);
    if (apply(result)) setEditing(null);
  }

  function saveAmendment(event) {
    event.preventDefault();
    const result = upsertAmendment(corpus, {
      clauseRef: draft.clauseRef,
      register: draft.register,
      effectiveFrom: draft.effectiveFrom || today,
      text: draft.text,
    });
    if (apply(result)) setEditing(null);
  }

  const amendmentFor = (clauseId) => amendments.find((item) => item.clause_ref === clauseId) ?? null;

  const field = (key) => ({
    value: draft[key] ?? '',
    onChange: (event) => setDraft({ ...draft, [key]: event.target.value }),
  });

  return (
    <details className="manager">
      <summary>
        Manage policies
        <span className="hint">
          {' '}· {counts.clauses} clauses · {counts.documents} documents · {counts.amendments} amendments
        </span>
      </summary>

      <div className="manager__body">
        <form className="manager__institution" onSubmit={saveInstitution}>
          <label>
            Institution name
            <input
              value={institution}
              onChange={(event) => setInstitutionDraft(event.target.value)}
              placeholder="Sample University"
            />
          </label>
          <button type="submit" className="button button--ghost button--small">
            Save name
          </button>
        </form>

        {error && <p className="hint hint--error">{error}</p>}

        {documents.map((doc) => {
          const owned = clauses.filter((clause) => clause.document === doc.id);
          return (
            <section key={doc.id} className="manager__doc">
              <header className="manager__docbar">
                <strong>{doc.title}</strong>
                <span className="hint">{owned.length} clauses</span>
                {confirming === `doc:${doc.id}` ? (
                  <span className="manager__confirm">
                    Delete document and its clauses?
                    <button
                      type="button"
                      className="link-button link-button--danger"
                      onClick={() => {
                        apply(removeDocument(corpus, doc.id));
                        setConfirming(null);
                      }}
                    >
                      Yes
                    </button>
                    <button type="button" className="link-button" onClick={() => setConfirming(null)}>
                      No
                    </button>
                  </span>
                ) : (
                  <button type="button" className="link-button" onClick={() => setConfirming(`doc:${doc.id}`)}>
                    delete document
                  </button>
                )}
              </header>

              <ul className="manager__list">
                {owned.map((clause) => (
                  <li key={clause.id}>
                    {editing === clause.id ? (
                      <form className="manager__form" onSubmit={saveClause}>
                        <div className="manager__grid">
                          <label>
                            Number
                            <input {...field('clause')} placeholder="4.2" />
                          </label>
                          <label>
                            Title
                            <input {...field('title')} placeholder="Late submission" />
                          </label>
                        </div>
                        <label>
                          Text
                          <textarea rows={3} {...field('text')} />
                        </label>
                        {amendmentFor(clause.id) && (
                          <p className="hint">
                            This is the original text. {amendmentFor(clause.id).register} replaces it from{' '}
                            {amendmentFor(clause.id).effective_from}, and the checker uses the amendment — edit it
                            under Amendments below.
                          </p>
                        )}
                        <div className="manager__formrow">
                          <button type="submit" className="button button--primary button--small">
                            Save clause
                          </button>
                          <button type="button" className="button button--ghost button--small" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="manager__row">
                        <span className="manager__num">{clause.clause}</span>
                        <div className="manager__content">
                          <span className="manager__title">
                            {clause.title || 'untitled'}
                            {amendmentFor(clause.id) && <span className="manager__flag">amended</span>}
                          </span>
                          <p className="manager__text">{clause.text}</p>
                        </div>
                        <div className="manager__actions">
                          <button type="button" className="link-button" onClick={() => startEdit(clause)}>
                            edit
                          </button>
                          {confirming === `clause:${clause.id}` ? (
                            <span className="manager__confirm">
                              Delete?
                              <button
                                type="button"
                                className="link-button link-button--danger"
                                onClick={() => {
                                  apply(removeClause(corpus, clause.id));
                                  setConfirming(null);
                                }}
                              >
                                Yes
                              </button>
                              <button type="button" className="link-button" onClick={() => setConfirming(null)}>
                                No
                              </button>
                            </span>
                          ) : (
                            <button type="button" className="link-button" onClick={() => setConfirming(`clause:${clause.id}`)}>
                              delete
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        {editing === 'new-clause' ? (
          <form className="manager__form" onSubmit={saveClause}>
            <div className="manager__grid">
              <label>
                Document
                <select
                  value={draft.documentId}
                  onChange={(event) => setDraft({ ...draft, documentId: event.target.value })}
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                  <option value="__new">New document…</option>
                </select>
              </label>
              <label>
                Number
                <input {...field('clause')} placeholder="4.2" />
              </label>
              <label>
                Title
                <input {...field('title')} placeholder="Late submission" />
              </label>
            </div>
            <label>
              Text
              <textarea rows={3} {...field('text')} placeholder="Work submitted after the deadline is penalised…" />
            </label>
            <div className="manager__formrow">
              <button type="submit" className="button button--primary button--small">
                Add clause
              </button>
              <button type="button" className="button button--ghost button--small" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="button button--ghost button--small" onClick={startNew}>
            Add clause
          </button>
        )}

        <section className="manager__doc">
          <header className="manager__docbar">
            <strong>Amendments</strong>
            <span className="hint">{amendments.length} registered</span>
          </header>

          {amendments.length > 0 && (
            <ul className="manager__list">
              {amendments.map((amendment) => (
                <li key={amendment.clause_ref}>
                  {editing === `amendment:${amendment.clause_ref}` ? (
                    <AmendmentForm
                      draft={draft}
                      setDraft={setDraft}
                      clauses={clauses}
                      onSubmit={saveAmendment}
                      onCancel={() => setEditing(null)}
                      field={field}
                    />
                  ) : (
                    <div className="manager__row">
                      <span className="manager__num">{amendment.effective_from}</span>
                      <div className="manager__content">
                        <span className="manager__title">{amendment.register}</span>
                        <p className="manager__text">
                          replaces clause {clauses.find((clause) => clause.id === amendment.clause_ref)?.clause ?? '?'} — {amendment.text}
                        </p>
                      </div>
                      <div className="manager__actions">
                        <button type="button" className="link-button" onClick={() => startAmendment(amendment)}>
                          edit
                        </button>
                        {confirming === `amendment:${amendment.clause_ref}` ? (
                          <span className="manager__confirm">
                            Delete?
                            <button
                              type="button"
                              className="link-button link-button--danger"
                              onClick={() => {
                                apply(removeAmendment(corpus, amendment.clause_ref));
                                setConfirming(null);
                              }}
                            >
                              Yes
                            </button>
                            <button type="button" className="link-button" onClick={() => setConfirming(null)}>
                              No
                            </button>
                          </span>
                        ) : (
                          <button type="button" className="link-button" onClick={() => setConfirming(`amendment:${amendment.clause_ref}`)}>
                            delete
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {editing === 'new-amendment' ? (
            <AmendmentForm
              draft={draft}
              setDraft={setDraft}
              clauses={clauses}
              onSubmit={saveAmendment}
              onCancel={() => setEditing(null)}
              field={field}
            />
          ) : (
            <button
              type="button"
              className="button button--ghost button--small"
              onClick={() => startAmendment(null)}
              disabled={clauses.length === 0}
            >
              Add amendment
            </button>
          )}
        </section>
      </div>
    </details>
  );
}

function AmendmentForm({ draft, setDraft, clauses, onSubmit, onCancel, field }) {
  return (
    <form className="manager__form" onSubmit={onSubmit}>
      <div className="manager__grid">
        <label>
          Replaces clause
          <select
            value={draft.clauseRef}
            onChange={(event) => setDraft({ ...draft, clauseRef: event.target.value })}
          >
            <option value="">Choose…</option>
            {clauses.map((clause) => (
              <option key={clause.id} value={clause.id}>
                {clause.clause} · {clause.title || clause.document}
              </option>
            ))}
          </select>
        </label>
        <label>
          Register label
          <input {...field('register')} placeholder="Amendments Register, item 4 (2025)" />
        </label>
        <label>
          Effective from
          <input type="date" {...field('effectiveFrom')} />
        </label>
      </div>
      <label>
        New text
        <textarea rows={3} {...field('text')} placeholder="The penalty is now…" />
      </label>
      <div className="manager__formrow">
        <button type="submit" className="button button--primary button--small">
          Save amendment
        </button>
        <button type="button" className="button button--ghost button--small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
