// One clause parser, used by the browser uploader and by scripts/ingest.mjs.
// Policies are numbered headings ("4.2 Late submission") followed by prose.
const CLAUSE_START = /^(?:clause\s+)?(\d+(?:\.\d+)*)[.)]?\s+(.*)$/i;
const AMENDMENT_START = /^(?:clause\s+)?(\d+(?:\.\d+)*)\s*(?:[-–—:]|is amended to read|now reads?)?\s*(.*)$/i;

/** PDF extraction breaks words across lines and leaves page furniture behind. */
export function cleanText(text = '') {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/([a-z])-\n([a-z])/g, '$1$2') // hyphenated line break
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !/^page\s+\d+(\s+of\s+\d+)?$/i.test(line))
    .filter((line) => !/^[-–—\s]*\d+[-–—\s]*$/.test(line))
    .filter(Boolean)
    .join('\n');
}

/**
 * @returns {Array<{ number: string, title: string, body: string }>}
 */
export function parseClauses(text = '') {
  const clauses = [];
  let current = null;

  for (const line of cleanText(text).split('\n')) {
    if (!line) continue;

    const match = line.match(CLAUSE_START);
    if (match && match[2]) {
      if (current) clauses.push(current);
      const rest = match[2].trim();
      // A short line with no full stop is a heading; otherwise it starts the body.
      const looksLikeHeading = rest.length <= 80 && !/[.!?]$/.test(rest) && rest.split(' ').length <= 10;
      current = {
        number: match[1],
        title: looksLikeHeading ? rest : '',
        body: looksLikeHeading ? '' : rest,
      };
      continue;
    }

    if (current) current.body = current.body ? `${current.body} ${line}` : line;
  }

  if (current) clauses.push(current);
  return clauses.filter((clause) => clause.body.trim().length >= 20);
}

/** Amendments read as "4.2 The penalty is now 10%…" and attach to a clause number. */
export function parseAmendments(text = '') {
  const items = [];
  let current = null;

  for (const line of cleanText(text).split('\n')) {
    if (!line) continue;
    const match = line.match(AMENDMENT_START);
    if (match) {
      if (current) items.push(current);
      current = { number: match[1], text: match[2].trim() };
      continue;
    }
    if (current) current.text = `${current.text} ${line}`.trim();
  }

  if (current) items.push(current);
  return items.filter((item) => item.text.length >= 15);
}

export function slugId(name = 'DOC') {
  return (
    String(name)
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toUpperCase()
      .slice(0, 24) || 'DOC'
  );
}
