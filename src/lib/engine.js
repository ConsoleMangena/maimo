// Deterministic claim checker: split an answer into claims, find the policy
// clause that governs each one, and decide TRUE / FALSE.
//
// No model call per claim, so the cost is flat regardless of answer length. The
// hard part is amendments: every clause keeps its versions, and a claim that
// matches a superseded version is FALSE with the operative clause quoted.
import {
  tokenize, bigrams, splitClaims, sentencesOf, measuresIn, formatMeasure, isNegated, normalize,
} from './text.js';

const MIN_SUPPORT = 0.2; // below this nothing in the policy set is on topic
const AMENDMENT_MARGIN = 0.04; // superseded version wins by this much => old rule repeated
const STRONG_MODAL = new Set(['must', 'shall', 'required', 'require', 'compulsory', 'mandatory']);
const PERMISSIVE_MODAL = new Set(['may', 'can', 'optional', 'permitted', 'entitled', 'allowed']);
const QUOTE_LIMIT = 320;
// A shared digit ("20 items" vs "20 working days") is not evidence. The match
// needs this much IDF mass from words before a clause may carry a verdict.
const MIN_CONTENT_SHARED = 1;
const isNumericToken = (token) => /^\d/.test(token);
const EXEMPTION =
  /\b(do not apply|does not apply|not applicable|no limit|no maximum|no minimum|no penalty|no restriction|not required|not necessary|exempt|waived|uncapped|unlimited)\b/;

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
    if (!claimNorm || !docNorm) return { score: 0, contentShared: 0, topHits: 0 };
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
    return { score: score + Math.min(0.15, hits * 0.035), contentShared, topHits };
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
    const sentenceTokens = sentence?.tokens ?? [];
    const clauseNegated = isNegated(sentenceTokens);
    if (isNegated(claimTokens) !== clauseNegated) {
      return clauseNegated
        ? `Clause ${entry.clause} forbids this; the claim allows it.`
        : `Clause ${entry.clause} states this; the claim denies it.`;
    }

    // "Word limits do not apply" negates the *rule*, not a verb inside it, so a
    // polarity match can still be a contradiction. Catch claims of exemption.
    const claimExempt = EXEMPTION.test(normalize(claimText));
    const clauseExempt = EXEMPTION.test(normalize(`${sentence?.text ?? ''} ${entry.text}`));
    if (claimExempt && !clauseExempt) {
      return `Clause ${entry.clause} applies a rule here; the claim says it does not.`;
    }

    const claimMeasures = measuresIn(claimText);
    const sentenceMeasures = measuresIn(sentence?.text ?? entry.text);
    for (const measure of claimMeasures) {
      const sameUnit = sentenceMeasures.filter((candidate) => candidate.unit === measure.unit);
      if (!sameUnit.length) continue;
      const nearest = sameUnit.reduce((best, candidate) =>
        Math.abs(candidate.value - measure.value) < Math.abs(best.value - measure.value) ? candidate : best,
      );
      if (nearest.value !== measure.value) {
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
    const claimTokens = tokenize(claim);
    const claimSet = new Set(claimTokens);
    const claimBigrams = new Set(bigrams(claimTokens));

    const claimContent = [...claimSet]
      .filter((token) => !isNumericToken(token))
      .sort((a, b) => idf(b) - idf(a))
      .slice(0, 3);

    const scored = docs
      .map((doc) => ({ doc, ...scoreDoc(claimSet, claimBigrams, doc, claimContent) }))
      .sort((a, b) => b.score - a.score);
    const hasContent = (item) =>
      Boolean(item) && item.contentShared >= MIN_CONTENT_SHARED && item.topHits >= 1;
    const bestOperative = scored.find((item) => item.doc.entry.status === 'operative') ?? null;
    const bestSuperseded = scored.find((item) => item.doc.entry.status === 'superseded') ?? null;
    const best = scored[0] ?? null;

    const base = { id: `claim-${index}`, claim };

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
        const specific = conflict(claim, claimTokens, amendmentSentence, bestOperative.doc.entry);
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

    // 2. Nothing in the policy set is on topic.
    if (!bestOperative || bestOperative.score < MIN_SUPPORT || !hasContent(bestOperative)) {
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

    // 3. On topic: does the governing sentence contradict the claim?
    const entry = bestOperative.doc.entry;
    const sentence = bestSentence(claimSet, bestOperative.doc);
    const problem = conflict(claim, claimTokens, sentence, entry);
    const confidence = bestOperative.score >= 0.45 ? 'high' : bestOperative.score >= 0.28 ? 'medium' : 'low';

    if (problem) {
      return {
        ...base,
        verdict: 'FALSE',
        reason: problem,
        quote: trimQuote(sentence?.text ?? entry.text),
        reference: reference(entry),
        nearest: false,
        confidence,
        score: Number(bestOperative.score.toFixed(3)),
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
      score: Number(bestOperative.score.toFixed(3)),
    };
  }

  return {
    corpus,
    check(answer) {
      const claims = splitClaims(answer).map(judge);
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
