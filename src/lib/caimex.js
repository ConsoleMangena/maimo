import { normalizeAgentConfig } from './settings.js';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** FastAPI/pydantic errors come back as a string or a list of field errors. */
function describeError(data, status) {
  const detail = data?.detail ?? data?.error?.message ?? data?.error;
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  if (Array.isArray(detail)) {
    const parts = detail.map((item) => item?.msg || item?.message).filter(Boolean);
    if (parts.length) return parts.join('; ');
  }
  if (detail) return JSON.stringify(detail);
  return `Request failed with status ${status}`;
}

async function request(path, { method = 'POST', body } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    throw new ApiError(describeError(data, response.status), response.status);
  }
  return { data, cost: response.headers.get('x-caimex-cost-usd') };
}

/** The two endpoints answer with different shapes; probe the plausible fields. */
function pickReply(data) {
  const candidates = [
    data?.output,
    data?.reply,
    data?.message,
    data?.text,
    data?.content,
    data?.answer,
    data?.choices?.[0]?.message?.content,
  ];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/**
 * @param {{ message: string, history?: Array<{role: string, content: string}>, config: object }} args
 */
export async function askAgent({ message, history = [], config }) {
  const agent = normalizeAgentConfig(config);

  if (agent.mode === 'run') {
    const { data, cost } = await request(`/v1/assistants/${agent.agentId}/run`, {
      body: { input: message },
    });
    const reply = pickReply(data);
    if (!reply) {
      throw new ApiError(
        `Unexpected response shape from /run: ${JSON.stringify(data).slice(0, 180)}`,
        200,
      );
    }
    return { reply, meta: data?.model || 'agent', cost };
  }

  const messages = [
    ...history.map(({ role, content }) => ({ role, content })),
    { role: 'user', content: message },
  ];
  const { data, cost } = await request('/v1/chat/completions', {
    body: { model: agent.model, messages },
  });
  const reply = pickReply(data);
  if (!reply) {
    throw new ApiError(
      `Unexpected response shape from /chat/completions: ${JSON.stringify(data).slice(0, 180)}`,
      200,
    );
  }
  const served = data?.caimex_routing?.served_model || data?.model || agent.model;
  return { reply, meta: served, cost };
}

/** One CAIMEX request per checked answer: it audits the clauses we selected. */
export async function reviewClaims(claims, config) {
  const rows = claims.map((claim) => ({
    id: claim.id,
    claim: claim.claim,
    verdict: claim.verdict,
    clause: claim.reference?.label ?? null,
    quote: claim.quote,
  }));

  const prompt = [
    'You are auditing a policy claim checker. Each item has a claim, the verdict it gave, and the clause text it relied on.',
    JSON.stringify(rows),
    'For each item decide if the verdict is right for the quoted clause. Reply with JSON only, no prose: [{"id":"claim-0","agree":true,"note":"one short sentence"}]',
  ].join('\n\n');

  const { reply, meta, cost } = await askAgent({ message: prompt, history: [], config });
  const parsed = parseReview(reply);
  return { rows: parsed, raw: parsed ? null : reply, meta, cost };
}

/** Cheap check that the configured agent (or gateway) answers. */
export async function testConnection(config) {
  const agent = normalizeAgentConfig(config);

  if (agent.mode === 'run') {
    const { data } = await request(`/v1/assistants/${agent.agentId}`, { method: 'GET' });
    const name = data?.name ?? 'agent';
    const model = data?.model ?? 'model unknown';
    const description = data?.description ? ` · ${String(data.description).slice(0, 90)}` : '';
    return { summary: `${name} · ${model}${description}` };
  }

  const { data } = await request('/v1/models', { method: 'GET' });
  const models = Array.isArray(data?.data) ? data.data.length : 0;
  return { summary: `${models} models available on this key` };
}

/** Pull the first JSON array out of a reply that may be wrapped in prose/fences. */
function parseReview(text = '') {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((row) => row && typeof row === 'object')
      .map((row) => ({
        id: String(row.id ?? ''),
        agree: row.agree === true || String(row.agree).toLowerCase() === 'true',
        note: typeof row.note === 'string' ? row.note.trim() : '',
      }))
      .filter((row) => row.id);
  } catch {
    return null;
  }
}
