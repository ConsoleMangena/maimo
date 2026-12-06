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
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100,
};

const NEGATIONS = new Set([
  'not', 'no', 'never', 'cannot', 'none', 'nor', 'neither', 'bar', 'prevent',
  'deny', 'exclude', 'refuse', 'block',
  'prohibited', 'forbidden', 'disallowed', 'illegal', 'banned',
]);

// "no more than three" limits a rule, it does not negate it.
const NEGATION_PHRASES = [
  /no more than/g, /no less than/g, /no fewer than/g, /no later than/g,
  /no earlier than/g, /no longer than/g, /no other than/g, /none other than/g,
  /no one else/g, /no one/g,
];

// Same word, different ending: "withdraws" / "withdrawing", "owe" / "owing".
const ALIASES = new Map(
  Object.entries({
    examination: 'exam', examinations: 'exam', exams: 'exam', exam: 'exam',
    owe: 'owe', owes: 'owe', owing: 'owe', owed: 'owe',
    withdraw: 'withdraw', withdraws: 'withdraw', withdrawing: 'withdraw', withdrawal: 'withdraw',
    barred: 'bar', bans: 'ban', banned: 'ban',
    instalment: 'instalment', instalments: 'instalment', installment: 'instalment', installments: 'instalment',
    refund: 'refund', refunds: 'refund', refunded: 'refund',
    approve: 'approve', approves: 'approve', approval: 'approve', approved: 'approve',
    pay: 'pay', pays: 'pay', paid: 'pay', payment: 'pay', payments: 'pay', payable: 'pay',
    renew: 'renew', renews: 'renew', renewed: 'renew', renewal: 'renew',
    accuse: 'accuse', accused: 'accuse', accusation: 'accuse',
    attend: 'attend', attends: 'attend', attendance: 'attend', attending: 'attend',
    accommodate: 'accommodate', accommodation: 'accommodate', accommodated: 'accommodate',
    register: 'register', registration: 'register', registered: 'register',
    appeal: 'appeal', appeals: 'appeal', appealed: 'appeal', appealing: 'appeal',
    apply: 'apply', applies: 'apply', application: 'apply', applications: 'apply',
    supervise: 'supervise', supervisor: 'supervise', supervision: 'supervise',
    investigate: 'investigate', investigation: 'investigate', investigations: 'investigate',
  }),
);

const UNITS = [
  [/^(%|percent|per ?cent)$/, 'percent'],
  [/^(working days?|days?)$/, 'day'],
  [/^hours?$/, 'hour'],
  [/^minutes?$/, 'minute'],
  [/^weeks?$/, 'week'],
  [/^months?$/, 'month'],
  [/^years?$/, 'year'],
  [/^credits?$/, 'credit'],
  [/^words?$/, 'word'],
  [/^marks?$/, 'mark'],
  [/^characters?$/, 'character'],
  [/^sessions?$/, 'session'],
  [/^(instalments?|installments?)$/, 'instalment'],
  [/^pages?$/, 'page'],
  [/^(km|kms|kilometres?|kilometers?)$/, 'km'],
];

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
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
    .map((token) => ALIASES.get(token) ?? token)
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

/** Negation of the rule itself, ignoring limits such as "no more than". */
export function isNegatedText(text = '') {
  let prepared = String(text).toLowerCase();
  for (const phrase of NEGATION_PHRASES) prepared = prepared.replace(phrase, ' ');
  return isNegated(tokenize(prepared));
}

const KNOWN_UNIT_WORD =
  /^(percent|working|days?|hours?|minutes?|weeks?|months?|years?|credits?|words?|marks?|characters?|sessions?|instalments?|installments?|pages?|kms?|kilometres?|kilometers?)$/;

function unitOf(raw) {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  for (const [pattern, unit] of UNITS) if (pattern.test(cleaned)) return unit;
  return cleaned;
}

/** Number words -> digits, without touching punctuation ("08:00" must survive). */
function expandNumbers(text) {
  return String(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|fifty|sixty|hundred)\b/g,
      (word) => String(WORD_NUMBERS[word]),
    )
    .replace(/\s+/g, ' ');
}

/**
 * Every comparable value in the text: 5%, three consecutive days, USD 150,
 * 17:00, 1 November, 120 credits, 200 km, the first hour…
 */
export function measuresIn(text = '') {
  const prepared = expandNumbers(text);
  const out = [];
  const push = (value, unit, start, end) => out.push({ value, unit, start, end });
  const overlaps = (start) => out.some((measure) => start >= measure.start && start < measure.end);

  // Money first: "USD 150" must not also read as a count of 150 somethings.
  const money = /\b(?:usd|us\$|\$)\s?(\d[\d,]*(?:\.\d+)?)/gi;
  let match = money.exec(prepared);
  while (match) {
    push(Number(match[1].replace(/,/g, '')), 'usd', match.index, match.index + match[0].length);
    match = money.exec(prepared);
  }

  // Clock times: 08:00 to 17:00
  const clock = /\b(\d{1,2}):(\d{2})\b/g;
  match = clock.exec(prepared);
  while (match) {
    push(Number(match[1]) * 60 + Number(match[2]), 'clock', match.index, match.index + match[0].length);
    match = clock.exec(prepared);
  }

  // Calendar days: 1 November
  const date = new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join('|')})\\b`, 'gi');
  match = date.exec(prepared);
  while (match) {
    const month = MONTHS.indexOf(match[2].toLowerCase()) + 1;
    push(month * 100 + Number(match[1]), 'date', match.index, match.index + match[0].length);
    match = date.exec(prepared);
  }

  // Numbers with a known unit, allowing a word or two between the two
  // ("three consecutive days", "at least five working days").
  const known =
    /(\d+(?:\.\d+)?)\s+(?:[a-z]+\s+){0,2}(%|percent|per cent|working days?|days?|hours?|minutes?|weeks?|months?|years?|credits?|words?|marks?|characters?|sessions?|instalments?|installments?|pages?|kms?|kilometres?|kilometers?)\b/g;
  match = known.exec(prepared);
  while (match) {
    if (!overlaps(match.index)) {
      push(Number(match[1]), unitOf(match[2]), match.index, match.index + match[0].length);
    }
    match = known.exec(prepared);
  }

  // "the first hour" is one hour, even with no digit in sight.
  const ordinal = /\b(?:the\s+)?(?:first|one)\s+(hour|day|week|month|year)\b/g;
  match = ordinal.exec(prepared);
  while (match) {
    if (!overlaps(match.index)) {
      push(1, unitOf(match[1]), match.index, match.index + match[0].length);
    }
    match = ordinal.exec(prepared);
  }

  // Anything else ("12 items", "3 attempts") compares on its own noun.
  const generic = /(\d+(?:\.\d+)?)\s+([a-z]{3,})/g;
  match = generic.exec(prepared);
  while (match) {
    const start = match.index;
    const word = match[2];
    if (
      !overlaps(start) &&
      !STOPWORDS.has(word) &&
      !KNOWN_UNIT_WORD.test(word) &&
      !MONTHS.includes(word)
    ) {
      push(Number(match[1]), `count:${stem(word)}`, start, start + match[0].length);
    }
    match = generic.exec(prepared);
  }

  return out.sort((a, b) => a.start - b.start);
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
  if (unit === 'usd') return `USD ${value}`;
  if (unit === 'clock') {
    const hours = Math.floor(value / 60);
    const minutes = value % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }
  if (unit === 'date') {
    const month = Math.floor(value / 100);
    const name = MONTHS[month - 1] ?? '';
    return `${value % 100} ${name.charAt(0).toUpperCase()}${name.slice(1)}`.trim();
  }
  const noun = unit.startsWith('count:') ? unit.slice('count:'.length) : unit;
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

/** "… (Section 2.8)" -> the claim without the citation, plus the numbers it cites. */
export function extractCitations(text = '') {
  const refs = [];
  const numbers = (body) => {
    for (const hit of body.matchAll(/\d+(?:\.\d+)+/g)) refs.push(hit[0]);
  };

  let out = String(text).replace(
    /\(\s*(?:see\s+)?(?:sections?|clauses?|sect\.)\s+([^)]*)\)/gi,
    (whole, body) => {
      numbers(body);
      return '';
    },
  );

  out = out.replace(/\b(?:sections?|clauses?|sect\.)\s+(\d+(?:\.\d+)+)/gi, (whole, number) => {
    refs.push(number);
    return '';
  });

  return {
    text: out.replace(/\s+([.,;:])/g, '$1').replace(/\s+/g, ' ').trim(),
    refs,
  };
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
