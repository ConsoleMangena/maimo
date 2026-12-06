// Text utilities for the claim checker. Deterministic, no network, no model.

const STOPWORDS = new Set(
  `a an the of and or to in for on at by with from as is are was were be been being
   that this these those it its if then than so such which who whom whose shall should
   would could might can will any all each per there their they them we our you your
   he she his her has have had do does did also within under over into upon further
   been more most very same other others both either neither while when where how`
    .split(/\s+/)
    .filter(Boolean),
);

const WORD_NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, hundred: 100,
};

const NEGATIONS = new Set([
  'not', 'no', 'never', 'cannot', 'none', 'nor', 'neither',
  'prohibited', 'forbidden', 'disallowed', 'illegal', 'banned',
]);

const UNITS = [
  [/^(%|percent|per ?cent)$/, 'percent'],
  [/^(working days?|days?)$/, 'day'],
  [/^weeks?$/, 'week'],
  [/^months?$/, 'month'],
  [/^years?$/, 'year'],
  [/^credits?$/, 'credit'],
  [/^words?$/, 'word'],
  [/^marks?$/, 'mark'],
];

export function normalize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9%\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(word) {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text = '') {
  return normalize(text)
    .split(/[^a-z0-9%]+/)
    .filter(Boolean)
    .map(stem)
    .filter((token) => token.length > 0 && !STOPWORDS.has(token));
}

export function bigrams(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length - 1; i += 1) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

export function isNegated(tokens) {
  return tokens.some((token) => NEGATIONS.has(token));
}

const KNOWN_UNIT_WORD = /^(percent|working|days?|weeks?|months?|years?|credits?|words?|marks?)$/;

function unitOf(raw) {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  for (const [pattern, unit] of UNITS) if (pattern.test(cleaned)) return unit;
  return cleaned;
}

function withWordNumbers(text) {
  return normalize(text).replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred)\b/g,
    (word) => String(WORD_NUMBERS[word]),
  );
}

/** Numeric claims with their unit: 5%, 10 working days, 120 credits… */
export function measuresIn(text = '') {
  const prepared = withWordNumbers(text);
  const out = [];

  // Known units first, so "20 working days" is a duration, not a count of "working".
  const known = /(\d+(?:\.\d+)?)\s*(%|percent|per cent|working days?|days?|weeks?|months?|years?|credits?|words?|marks?)/g;
  let match = known.exec(prepared);
  while (match) {
    out.push({
      value: Number(match[1]),
      unit: unitOf(match[2]),
      start: match.index,
      end: match.index + match[0].length,
    });
    match = known.exec(prepared);
  }

  // Anything else ("12 items", "3 attempts") compares on its own noun.
  const generic = /(\d+(?:\.\d+)?)\s+([a-z]{2,})/g;
  match = generic.exec(prepared);
  while (match) {
    const start = match.index;
    const end = start + match[0].length;
    const word = match[2];
    const overlaps = out.some((measure) => start >= measure.start && start < measure.end);
    if (!overlaps && !KNOWN_UNIT_WORD.test(word)) {
      out.push({ value: Number(match[1]), unit: `count:${stem(word)}`, start, end });
    }
    match = generic.exec(prepared);
  }

  return out;
}

/**
 * One claim per line item and per sentence. Headings, bullets and fragments
 * shorter than three words are dropped so the verdict list stays meaningful.
 */
export function sentencesOf(text = '') {
  return String(text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function formatMeasure({ value, unit }) {
  if (unit === 'percent') return `${value}%`;
  const noun = unit.startsWith('count:') ? unit.slice('count:'.length) : unit;
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

export function splitClaims(answer = '') {
  return String(answer)
    .split(/\r?\n/)
    .flatMap((line) =>
      line
        .replace(/^[\s>*\-•·]+/, '')
        .replace(/^\d+[.)]\s*/, '')
        .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/),
    )
    .map((claim) => claim.replace(/\s+/g, ' ').trim())
    .filter((claim) => claim.split(' ').length >= 3)
    .filter((claim) => /[a-z]/i.test(claim))
    .filter((claim) => !claim.endsWith('?'));
}
