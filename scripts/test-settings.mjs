// Assertions for the runtime agent configuration used by the Connection panel.
import { DEFAULT_AGENT, normalizeAgentConfig, agentLabel } from '../src/lib/settings.js';

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`);
}

check('defaults come from env', normalizeAgentConfig(), DEFAULT_AGENT);
check('unknown mode falls back to chat', normalizeAgentConfig({ mode: 'banana' }).mode, 'chat');
check('run mode kept', normalizeAgentConfig({ mode: 'run' }).mode, 'run');
check('agent id trimmed', normalizeAgentConfig({ agentId: '  abc-123-def  ' }).agentId, 'abc-123-def');
check('empty agent id falls back', normalizeAgentConfig({ agentId: '   ' }).agentId, DEFAULT_AGENT.agentId);
check('ids with spaces rejected', normalizeAgentConfig({ agentId: 'not an id' }).agentId, DEFAULT_AGENT.agentId);
check('model kept', normalizeAgentConfig({ model: 'deepseek-v4-flash' }).model, 'deepseek-v4-flash');
check('blank model falls back', normalizeAgentConfig({ model: ' ' }).model, DEFAULT_AGENT.model);
check('label for gateway', agentLabel({ mode: 'chat', model: 'caimex/auto' }), 'gateway · caimex/auto');
check('label for agent', agentLabel({ mode: 'run', agentId: '0b1f02a3-0e51-4f46' }), 'agent 0b1f02a3…');

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`} · settings checks`);
process.exit(failures === 0 ? 0 : 1);
