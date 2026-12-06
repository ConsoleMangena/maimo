const env = import.meta.env ?? {};

const STORAGE_KEY = 'hc.agent.v1';

export const DEFAULT_AGENT = {
  mode: env.VITE_CAIMEX_MODE === 'run' ? 'run' : 'chat',
  agentId: env.VITE_CAIMEX_AGENT_ID || '0b1f02a3-0e51-4f46-a938-2e6d4debe299',
  model: env.VITE_CAIMEX_MODEL || 'caimex/auto',
};

const AGENT_ID = /^[A-Za-z0-9_-]{6,64}$/;
const MODEL = /^[A-Za-z0-9._/-]{2,64}$/;

/** Anything the UI receives is coerced into a callable configuration. */
export function normalizeAgentConfig(input = {}) {
  const mode = input.mode === 'run' ? 'run' : 'chat';
  const agentId = String(input.agentId ?? '').trim();
  const model = String(input.model ?? '').trim();
  return {
    mode,
    agentId: AGENT_ID.test(agentId) ? agentId : DEFAULT_AGENT.agentId,
    model: MODEL.test(model) ? model : DEFAULT_AGENT.model,
  };
}

export function loadAgentConfig() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AGENT };
    return normalizeAgentConfig({ ...DEFAULT_AGENT, ...JSON.parse(raw) });
  } catch {
    return { ...DEFAULT_AGENT };
  }
}

export function saveAgentConfig(config) {
  const clean = normalizeAgentConfig(config);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // private mode: the setting still applies for this session
  }
  return clean;
}

export function agentLabel(config) {
  const agent = normalizeAgentConfig(config);
  return agent.mode === 'run'
    ? `agent ${agent.agentId.slice(0, 8)}…`
    : `gateway · ${agent.model}`;
}
