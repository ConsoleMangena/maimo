// Deterministic claim checker: split an answer into claims, find the policy
// clause that governs each one, and decide TRUE / FALSE.
//
// No model call per claim, so the cost is flat regardless of answer length. The
// hard part is amendments: every clause keeps its versions, and a claim that
// matches a superseded version is FALSE with the operative clause quoted.
import {
  tokenize, bigrams, splitClaims, sentencesOf, measuresIn, formatMeasure,
  isNegatedText, extractCitations, normalize,
} from './text.js';

const MIN_SUPPORT = 0.18; // below this nothing in the policy set is on topic
const AMENDMENT_MARGIN = 0.04; // superseded version wins by this much => old rule repeated
const MISATTRIBUTED_MARGIN = 0.06; // the rule sits in another clause than the one cited
const COVERAGE_MIN = 0.38; // share of the claim's distinctive words the clause must carry
const STRONG_MODAL = new Set(['must', 'required', 'require', 'compulsory', 'mandatory']);
const PERMISSIVE_MODAL = new Set(['may', 'optional', 'permitted', 'allowed']);
const QUOTE_LIMIT = 320;
// A shared digit ("20 items" vs "20 working days") is not evidence. The match
// needs this much IDF mass from words before a clause may carry a verdict.
const MIN_CONTENT_SHARED = 1;
const isNumericToken = (token) => /^\d/.test(token);
const EXEMPTION =
  /\b(do not apply|does not apply|not applicable|no limit|no maximum|no minimum|no penalty|no restriction|not required|not necessary|exempt|waived|uncapped|unlimited)\b/;

// Roles and named bodies: "the Bursar" against "the Finance Committee".
const ROLE =
  /\b(?:Bursar|Registrar|Senate|Council|Committee|Board|Unit|Dean|Officer|Director|Manager|Librarian)\b/g;

function entitiesIn(text) {
  const found = new Set();
  const source = String(text);
  for (const hit of source.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g)) {
    found.add(hit[1].toLowerCase());
  }
  for (const hit of source.matchAll(ROLE)) found.add(hit[0].toLowerCase());
  return found;
}

// Hours in a unit, so "seven days" can be compared with "48 hours".
const TIME_HOURS = { minute: 1 / 60, hour: 1, day: 24, week: 168 };

function buildCorpus(policies = {}, amendments = {}) {
  const documents = new Map((policies.documents ?? []).map((doc) => [doc.id, doc]));
  const versions = new Map();

  for (const clause of policies.clauses ?? []) {
    versions.set(clause.id, [{
      id: clause.id,
      baseId: clause.id,
      documentId: clause.document,
      documentTitle: documents.get(clause.document)?.title ?? clause.document,
      clause: clause.clause,
      title: clause.title ?? '',
      text: clause.text,
      effective: clause.effective_from ?? '1970-01-01',
      amendedBy: null,
    }]);
  }

  for (const amendment of amendments.amendments ?? []) {
    const list = versions.get(amendment.clause_ref);
    if (!list) continue; // an amendment to a policy we were not given
    list.push({
      ...list[0],
      id: `${amendment.clause_ref}#${amendment.id}`,
      text: amendment.text,
      effective: amendment.effective_from ?? '1970-01-01',
      amendedBy: amendment.register ?? amendment.id,
    });
  }

  const entries = [];
  for (const list of versions.values()) {
    const sorted = [...list].sort((a, b) => a.effective.localeCompare(b.effective));
    const current = sorted[sorted.length - 1];
    sorted.forEach((version, index) => {
      entries.push(
        index === sorted.length - 1
          ? { ...version, status: 'operative' }
          : { ...version, status: 'superseded', replacedBy: current.amendedBy ?? 'a later amendment' },
      );
    });
  }

  return {
    institution: policies.institution ?? 'University',
    entries,
    stats: {
      documents: documents.size,
      clauses: entries.filter((entry) => entry.status === 'operative').length,
      amendments: entries.filter((entry) => entry.status === 'operative' && entry.amendedBy).length,
    },
  };
}

function firstModal(tokens) {
  for (const token of tokens) {
    if (STRONG_MODAL.has(token) || PERMISSIVE_MODAL.has(token)) return token;
  }
  return null;
}

function trimQuote(text = '') {
  const clean = String(text).trim();
  return clean.length > QUOTE_LIMIT ? `${clean.slice(0, QUOTE_LIMIT - 1).trimEnd()}…` : clean;
}

/** Compare two measures, allowing minutes/hours/days/weeks to talk to each other. */
function sameMeasureKind(a, b) {
  if (a.unit === b.unit) return true;
  return Boolean(TIME_HOURS[a.unit] && TIME_HOURS[b.unit]);
}

function measureValue(measure) {
  return TIME_HOURS[measure.unit] ? measure.value * TIME_HOURS[measure.unit] : measure.value;
}

export function createChecker(policies, amendments) {
  const corpus = buildCorpus(policies, amendments);

  const docs = corpus.entries.map((entry) => {
    const tokens = tokenize(`${entry.title} ${entry.text}`);
    const sentences = sentencesOf(entry.text).map((text) => {
      const sentenceTokens = tokenize(text);
      return { text, tokens: sentenceTokens, set: new Set(sentenceTokens) };
    });
    return {
      entry,
      tokens,
      set: new Set(tokens),
      bigrams: new Set(bigrams(tokens)),
      sentences,
    };
  });

  const df = new Map();
  for (const doc of docs) for (const token of doc.set) df.set(token, (df.get(token) ?? 0) + 1);
  const total = docs.length || 1;
  const idf = (token) => Math.log(1 + total / (df.get(token) ?? 1));

  function scoreDoc(claimSet, claimBigrams, doc, claimContent) {
    let shared = 0;
    let contentShared = 0;
    let claimNorm = 0;
    let docNorm = 0;
    for (const token of claimSet) {
      const weight = idf(token);
      claimNorm += weight * weight;
    }
    for (const token of doc.set) {
      const weight = idf(token);
      docNorm += weight * weight;
    }
    if (!claimNorm || !docNorm) return { score: 0, contentShared: 0, topHits: 0, coverage: 0 };
    for (const token of claimSet) {
      if (!doc.set.has(token)) continue;
      shared += idf(token) ** 2;
      if (!isNumericToken(token)) contentShared += idf(token);
    }
    let score = shared / Math.sqrt(claimNorm * docNorm);
    let hits = 0;
    for (const gram of claimBigrams) if (doc.bigrams.has(gram)) hits += 1;
    // Generic words ("student", "may") match everything; demand at least one of
    // the claim's most distinctive words before a clause may carry a verdict.
    const topHits = claimContent.filter((token) => doc.set.has(token)).length;

    // How much of the claim's distinctive wording the clause actually carries.
    let weight = 0;
    let carried = 0;
    for (const token of claimContent) {
      const tokenWeight = idf(token);
      weight += tokenWeight;
      if (doc.set.has(token)) carried += tokenWeight;
    }
    const coverage = weight ? carried / weight : 0;

    return { score: score + Math.min(0.15, hits * 0.035), contentShared, topHits, coverage };
  }

  /** The sentence inside the clause that actually governs the claim. */
  function bestSentence(claimSet, doc) {
    let best = null;
    for (const sentence of doc.sentences) {
      let shared = 0;
      let norm = 0;
      for (const token of sentence.set) {
        const weight = idf(token);
        norm += weight * weight;
        if (claimSet.has(token)) shared += weight * weight;
      }
      const score = norm ? shared / Math.sqrt(norm) : 0;
      if (!best || score > best.score) best = { ...sentence, score };
    }
    return best;
  }

  function conflict(claimText, claimTokens, sentence, entry) {
    const clauseText = sentence?.text ?? entry.text;
    const sentenceTokens = sentence?.tokens ?? [];
    const clauseNegated = isNegatedText(clauseText);
    if (isNegatedText(claimText) !== clauseNegated) {
      return clauseNegated
        ? `Clause ${entry.clause} forbids this; the claim allows it.`
        : `Clause ${entry.clause} states this; the claim denies it.`;
    }

    // "Word limits do not apply" negates the *rule*, not a verb inside it, so a
    // polarity match can still be a contradiction. Catch claims of exemption.
    const claimExempt = EXEMPTION.test(normalize(claimText));
    const clauseExempt = EXEMPTION.test(normalize(`${clauseText} ${entry.text}`));
    if (claimExempt && !clauseExempt) {
      return `Clause ${entry.clause} applies a rule here; the claim says it does not.`;
    }

    // A different body approves, decides or charges: that is a different rule.
    const claimEntities = entitiesIn(claimText);
    const clauseEntities = entitiesIn(clauseText);
    if (
      claimEntities.size &&
      clauseEntities.size &&
      ![...claimEntities].some((name) => clauseEntities.has(name))
    ) {
      return `Clause ${entry.clause} names ${[...clauseEntities].join(', ')}, not ${[...claimEntities].join(', ')}.`;
    }

    // "only for damage they cause" narrows a rule that the clause applies in full.
    if (/\bonly\s+for\b/i.test(claimText) && !/\bonly\b/i.test(clauseText)) {
      return `Clause ${entry.clause} applies this in full; the claim narrows it.`;
    }

    const claimMeasures = measuresIn(claimText);
    const sentenceMeasures = measuresIn(clauseText);
    for (const measure of claimMeasures) {
      const sameUnit = sentenceMeasures.filter((candidate) => sameMeasureKind(candidate, measure));
      if (!sameUnit.length) continue;
      const nearest = sameUnit.reduce((best, candidate) =>
        Math.abs(measureValue(candidate) - measureValue(measure)) <
        Math.abs(measureValue(best) - measureValue(measure))
          ? candidate
          : best,
      );
      if (measureValue(nearest) !== measureValue(measure)) {
        return `The claim says ${formatMeasure(measure)}; clause ${entry.clause} says ${formatMeasure(nearest)}.`;
      }
    }

    const claimModal = firstModal(claimTokens);
    const clauseModal = firstModal(sentenceTokens);
    if (claimModal && clauseModal) {
      if (STRONG_MODAL.has(claimModal) && PERMISSIVE_MODAL.has(clauseModal)) {
        return `Clause ${entry.clause} is permissive ("${clauseModal}"), not compulsory.`;
      }
      if (PERMISSIVE_MODAL.has(claimModal) && STRONG_MODAL.has(clauseModal)) {
        return `Clause ${entry.clause} is compulsory ("${clauseModal}"), not optional.`;
      }
    }
    return null;
  }

  function reference(entry) {
    if (!entry) return null;
    return {
      id: entry.baseId ?? entry.id,
      document: entry.documentTitle,
      clause: entry.clause,
      label: `${entry.documentTitle} ${entry.clause}`,
      amendedBy: entry.amendedBy,
    };
  }

  function judge(claim, index) {
    const { text: body, refs } = extractCitations(claim);
    const claimTokens = tokenize(body);
    const claimSet = new Set(claimTokens);
    const claimBigrams = new Set(bigrams(claimTokens));

    const claimContent = [...claimSet]
      .filter((token) => !isNumericToken(token))
      .sort((a, b) => idf(b) - idf(a))
      .slice(0, 6);

    const scored = docs
      .map((doc) => ({ doc, ...scoreDoc(claimSet, claimBigrams, doc, claimContent) }))
      .sort((a, b) => b.score - a.score);
    const hasContent = (item) =>
      Boolean(item) && item.contentShared >= MIN_CONTENT_SHARED && item.topHits >= 1;
    const usable = (item) =>
      Boolean(item) &&
      item.score >= MIN_SUPPORT &&
      hasContent(item) &&
      item.coverage >= COVERAGE_MIN;

    const bestOperative = scored.find((item) => item.doc.entry.status === 'operative') ?? null;
    const bestSuperseded = scored.find((item) => item.doc.entry.status === 'superseded') ?? null;
    const best = scored[0] ?? null;

    const base = {
      id: `claim-${index}`,
      claim,
      debug: {
        refs,
        best: best?.doc.entry.clause ?? null,
        bestScore: Number((best?.score ?? 0).toFixed(3)),
        bestCoverage: Number((best?.coverage ?? 0).toFixed(2)),
        operativeScore: Number((bestOperative?.score ?? 0).toFixed(3)),
        operativeCoverage: Number((bestOperative?.coverage ?? 0).toFixed(2)),
      },
    };

    // 1. The claim repeats a rule the Amendments Register replaced.
    if (
      bestSuperseded &&
      bestOperative &&
      hasContent(bestSuperseded) &&
      hasContent(bestOperative) &&
      bestSuperseded.score >= MIN_SUPPORT &&
      bestSuperseded.score - bestOperative.score >= AMENDMENT_MARGIN
    ) {
      // Same clause, new wording: say what actually differs (10% not 5%) rather
      // than vaguely blaming the register.
      const sameClause =
        (bestSuperseded.doc.entry.baseId ?? bestSuperseded.doc.entry.id) ===
        (bestOperative.doc.entry.baseId ?? bestOperative.doc.entry.id);
      if (sameClause) {
        const amendmentSentence = bestSentence(claimSet, bestOperative.doc);
        const specific = conflict(body, claimTokens, amendmentSentence, bestOperative.doc.entry);
        if (specific) {
          return {
            ...base,
            verdict: 'FALSE',
            reason: specific,
            quote: trimQuote(bestOperative.doc.entry.text),
            reference: reference(bestOperative.doc.entry),
            nearest: false,
            confidence: 'high',
            score: Number(bestOperative.score.toFixed(3)),
          };
        }
      }

      return {
        ...base,
        verdict: 'FALSE',
        reason: `This is the pre-amendment rule. ${bestSuperseded.doc.entry.replacedBy} replaced it with the text quoted below.`,
        quote: trimQuote(bestOperative.doc.entry.text),
        reference: reference(bestOperative.doc.entry),
        nearest: false,
        confidence: 'high',
        score: Number(bestOperative.score.toFixed(3)),
      };
    }

    // 2. The claim names a clause. If the rule actually sits somewhere else, the
    // citation is the error, whatever the wording looks like.
    let chosen = bestOperative;
    if (refs.length) {
      const cited = refs
        .map((number) => scored.find((item) =>
          item.doc.entry.status === 'operative' && item.doc.entry.clause === number) ?? null)
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)[0] ?? null;

      if (cited && cited !== bestOperative && !usable(cited) && usable(bestOperative)) {
        return {
          ...base,
          verdict: 'FALSE',
          reason: `Section ${refs[0]} does not say this; the rule is in clause ${bestOperative.doc.entry.clause}.`,
          quote: trimQuote(bestOperative.doc.entry.text),
          reference: reference(bestOperative.doc.entry),
          nearest: false,
          confidence: 'high',
          score: Number(bestOperative.score.toFixed(3)),
        };
      }

      if (
        cited &&
        bestOperative &&
        cited !== bestOperative &&
        usable(bestOperative) &&
        bestOperative.score - cited.score >= MISATTRIBUTED_MARGIN
      ) {
        return {
          ...base,
          verdict: 'FALSE',
          reason: `Section ${refs[0]} does not say this; the rule is in clause ${bestOperative.doc.entry.clause}.`,
          quote: trimQuote(bestOperative.doc.entry.text),
          reference: reference(bestOperative.doc.entry),
          nearest: false,
          confidence: 'high',
          score: Number(bestOperative.score.toFixed(3)),
        };
      }

      if (cited) chosen = cited;
    }

    // 3. Nothing in the policy set is on topic, or the claim is mostly invented.
    if (!usable(chosen)) {
      return {
        ...base,
        verdict: 'FALSE',
        reason: 'No clause in the policy set supports this claim.',
        quote: trimQuote(best?.doc.entry.text ?? ''),
        reference: reference(best?.doc.entry),
        nearest: true,
        confidence: 'low',
        score: Number((best?.score ?? 0).toFixed(3)),
      };
    }

    // 4. On topic: does the governing sentence contradict the claim?
    const entry = chosen.doc.entry;
    const sentence = bestSentence(claimSet, chosen.doc);
    const problem = conflict(body, claimTokens, sentence, entry);
    const confidence = chosen.score >= 0.45 ? 'high' : chosen.score >= 0.28 ? 'medium' : 'low';

    if (problem) {
      return {
        ...base,
        verdict: 'FALSE',
        reason: problem,
        quote: trimQuote(sentence?.text ?? entry.text),
        reference: reference(entry),
        nearest: false,
        confidence,
        score: Number(chosen.score.toFixed(3)),
      };
    }

    return {
      ...base,
      verdict: 'TRUE',
      reason: `Backed by clause ${entry.clause}.`,
      quote: trimQuote(sentence?.text ?? entry.text),
      reference: reference(entry),
      nearest: false,
      confidence,
      score: Number(chosen.score.toFixed(3)),
    };
  }

  return {
    corpus,
    check(answer) {
      // A FALSE claim that lost to a real clause gets the sentence it should
      // have said; "no support" claims get nothing to copy.
      const claims = splitClaims(answer)
        .map(judge)
        .map((claim) =>
          claim.verdict === 'FALSE' && !claim.nearest && claim.quote
            ? { ...claim, correction: claim.quote }
            : claim,
        );
      return {
        claims,
        summary: {
          total: claims.length,
          true: claims.filter((result) => result.verdict === 'TRUE').length,
          false: claims.filter((result) => result.verdict === 'FALSE').length,
        },
        stats: corpus.stats,
      };
    },
  };
}
