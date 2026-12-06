import { useMemo, useRef, useState } from 'react';
import { parseClauses, parseAmendments, slugId } from '../lib/parse.js';
import { pdfToText } from '../lib/pdfText.js';

const today = () => new Date().toISOString().slice(0, 10);

async function readFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return pdfToText(file);
  return file.text();
}

/**
 * Loads policies (and optionally an amendments register) from files in the
 * browser. Nothing leaves the machine: the parse happens locally, and the
 * result is kept in localStorage.
 */
export default function PolicyUploader({ corpus, onLoad, onReset }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [amendmentDate, setAmendmentDate] = useState(today());
  const policyInput = useRef(null);
  const amendmentInput = useRef(null);

  const usingUpload = corpus?.source !== 'sample';
  const stats = useMemo(() => {
    const clauses = corpus?.policies?.clauses ?? [];
    const documents = corpus?.policies?.documents ?? [];
    const amendments = corpus?.amendments?.amendments ?? [];
    return { clauses: clauses.length, documents: documents.length, amendments: amendments.length };
  }, [corpus]);

  async function ingest(files, kind) {
    setError(null);
    setBusy(true);
    try {
      const list = [...files];
      if (!list.length) return;

      // First upload replaces the sample corpus; later uploads add to it.
      const seed = corpus?.source !== 'sample' ? corpus : null;
      const policies = {
        institution: seed?.policies?.institution ?? 'University',
        documents: [...(seed?.policies?.documents ?? [])],
        clauses: [...(seed?.policies?.clauses ?? [])],
      };
      const amendments = { amendments: [...(seed?.amendments?.amendments ?? [])] };
      const fileNotes = [];

      for (const file of list) {
        const text = await readFile(file);

        if (kind === 'amendments') {
          const items = parseAmendments(text);
          if (!items.length) throw new Error(`No numbered amendments found in ${file.name}.`);
          for (const item of items) {
            const target = policies.clauses.find((clause) => clause.clause === item.number);
            if (!target) continue; // amendment for a clause we do not have
            const entry = {
              id: `${target.id}-amd`,
              register: `${file.name}: clause ${item.number}`,
              clause_ref: target.id,
              effective_from: amendmentDate,
              text: item.text,
            };
            const at = amendments.amendments.findIndex((existing) => existing.clause_ref === entry.clause_ref);
            if (at >= 0) amendments.amendments[at] = entry;
            else amendments.amendments.push(entry);
          }
          fileNotes.push({ name: file.name, kind: 'amendments', count: amendments.amendments.length });
          continue;
        }

        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.clauses)) {
            policies.documents = [...new Set([...policies.documents, ...(parsed.documents ?? [])])];
            for (const clause of parsed.clauses) {
              const at = policies.clauses.findIndex((existing) => existing.id === clause.id);
              if (at >= 0) policies.clauses[at] = clause;
              else policies.clauses.push(clause);
            }
            fileNotes.push({ name: file.name, kind: 'policy', count: parsed.clauses.length });
            continue;
          }
          if (Array.isArray(parsed.amendments)) {
            for (const amendment of parsed.amendments) {
              const at = amendments.amendments.findIndex((existing) => existing.clause_ref === amendment.clause_ref);
              if (at >= 0) amendments.amendments[at] = amendment;
              else amendments.amendments.push(amendment);
            }
            fileNotes.push({ name: file.name, kind: 'amendments', count: parsed.amendments.length });
            continue;
          }
        }

        const clauses = parseClauses(text);
        if (!clauses.length) {
          throw new Error(
            `No numbered clauses found in ${file.name}. If it is a scanned PDF the text cannot be read — export it as text first.`,
          );
        }

        const documentId = slugId(file.name);
        policies.documents = [
          ...policies.documents.filter((doc) => doc.id !== documentId),
          { id: documentId, title: file.name.replace(/\.[^.]+$/, ''), version: '' },
        ];
        policies.clauses = policies.clauses.filter((clause) => clause.document !== documentId);
        for (const clause of clauses) {
          policies.clauses.push({
            id: `${documentId}-${clause.number}`,
            document: documentId,
            clause: clause.number,
            title: clause.title,
            effective_from: '1970-01-01',
            text: clause.body,
          });
        }
        // Point amendments that already existed at the document we just replaced.
        for (const amendment of amendments.amendments) {
          const match = amendment.clause_ref?.match(/-(\d+(?:\.\d+)*)-amd$/);
          if (!match) continue;
          const replacement = policies.clauses.find((clause) => clause.clause === match[1]);
          if (replacement) amendment.clause_ref = replacement.id;
        }
        fileNotes.push({ name: file.name, kind: 'policy', count: clauses.length });
      }

      if (!policies.clauses.length) throw new Error('No clauses loaded.');
      onLoad({ policies, amendments, source: 'custom', files: [...(seed?.files ?? []), ...fileNotes] });
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  function onDrop(event, kind) {
    event.preventDefault();
    setDragging(false);
    ingest(event.dataTransfer.files, kind);
  }

  const zoneProps = (kind) => ({
    onDragOver: (event) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event) => onDrop(event, kind),
  });

  return (
    <section className={dragging ? 'uploader uploader--dragging' : 'uploader'}>
      <div className="uploader__zones">
        <div className="uploader__zone" {...zoneProps('policies')}>
          <strong>Policies</strong>
          <p className="hint">Drop PDF or text files here, or</p>
          <button type="button" className="button button--ghost button--small" onClick={() => policyInput.current?.click()}>
            Choose files
          </button>
          <input
            ref={policyInput}
            type="file"
            accept=".pdf,.txt,.md,.json"
            multiple
            hidden
            onChange={(event) => ingest(event.target.files, 'policies')}
          />
        </div>

        <div className="uploader__zone" {...zoneProps('amendments')}>
          <strong>Amendments register</strong>
          <p className="hint">Optional. Replaces clauses from</p>
          <input
            type="date"
            className="uploader__date"
            value={amendmentDate}
            onChange={(event) => setAmendmentDate(event.target.value)}
            aria-label="Amendments effective from"
          />
          <button type="button" className="button button--ghost button--small" onClick={() => amendmentInput.current?.click()}>
            Choose file
          </button>
          <input
            ref={amendmentInput}
            type="file"
            accept=".pdf,.txt,.md,.json"
            hidden
            onChange={(event) => ingest(event.target.files, 'amendments')}
          />
        </div>
      </div>

      {busy && <p className="hint">Reading and parsing…</p>}
      {error && <p className="hint hint--error">{error}</p>}

      <div className="uploader__status">
        <span>
          {usingUpload ? 'Using your documents' : 'Using sample policies'} ·{' '}
          <strong>{stats.clauses}</strong> clauses · <strong>{stats.documents}</strong> documents ·{' '}
          <strong>{stats.amendments}</strong> amendments
        </span>
        {usingUpload && (
          <button type="button" className="link-button" onClick={onReset}>
            Back to sample policies
          </button>
        )}
      </div>

      {usingUpload && corpus.files?.length > 0 && (
        <ul className="uploader__files">
          {corpus.files.map((file) => (
            <li key={`${file.name}-${file.kind}`}>
              {file.name} <span className="hint">· {file.count} {file.kind === 'policy' ? 'clauses' : 'amendments'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
