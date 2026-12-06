import { useEffect, useState } from 'react';
import { ApiError, testConnection } from '../lib/caimex.js';
import { agentLabel, DEFAULT_AGENT, saveAgentConfig } from '../lib/settings.js';

/**
 * Runtime configuration for the CAIMEX call: which route, which agent, which
 * model. The API key is deliberately not editable here — it stays in the
 * server-side .env so it can never reach the browser bundle.
 */
export default function AgentSettings({ config, onChange }) {
  const [draft, setDraft] = useState(config);
  const [test, setTest] = useState({ state: 'idle' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  function update(patch) {
    setDraft({ ...draft, ...patch });
    setSaved(false);
    setTest({ state: 'idle' });
  }

  function save(event) {
    event.preventDefault();
    onChange(saveAgentConfig(draft));
    setSaved(true);
  }

  async function runTest() {
    setTest({ state: 'loading' });
    try {
      const result = await testConnection(draft);
      setTest({ state: 'ok', text: result.summary });
    } catch (error) {
      const status = error instanceof ApiError && error.status ? `HTTP ${error.status} · ` : '';
      setTest({ state: 'error', text: `${status}${error.message}` });
    }
  }

  return (
    <details className="agent-settings">
      <summary>
        Connection
        <span className="hint"> · {agentLabel(config)}</span>
      </summary>

      <form className="agent-settings__body" onSubmit={save}>
        <fieldset className="agent-settings__modes">
          <legend>Route</legend>
          <label>
            <input
              type="radio"
              name="agent-mode"
              value="chat"
              checked={draft.mode === 'chat'}
              onChange={() => update({ mode: 'chat' })}
            />
            Gateway · /chat/completions
          </label>
          <label>
            <input
              type="radio"
              name="agent-mode"
              value="run"
              checked={draft.mode === 'run'}
              onChange={() => update({ mode: 'run' })}
            />
            Agent · /assistants/:id/run
          </label>
        </fieldset>

        <label className="agent-settings__field">
          Agent ID
          <input
            value={draft.agentId}
            onChange={(event) => update({ agentId: event.target.value })}
            placeholder={DEFAULT_AGENT.agentId}
            spellCheck="false"
            disabled={draft.mode !== 'run'}
          />
        </label>

        <label className="agent-settings__field">
          Model <span className="hint">(gateway only)</span>
          <input
            value={draft.model}
            onChange={(event) => update({ model: event.target.value })}
            placeholder={DEFAULT_AGENT.model}
            spellCheck="false"
            disabled={draft.mode !== 'chat'}
          />
        </label>

        <div className="agent-settings__row">
          <button type="submit" className="button button--ghost button--small">
            Save
          </button>
          <button type="button" className="button button--ghost button--small" onClick={runTest}>
            Test connection
          </button>
          {saved && <span className="hint">Saved — reviews will use this route.</span>}
        </div>

        {test.state === 'loading' && <p className="hint">Testing…</p>}
        {test.state === 'ok' && <p className="hint hint--ok">Connected · {test.text}</p>}
        {test.state === 'error' && <p className="hint hint--error">{test.text}</p>}

        <p className="hint">
          The API key is not entered here. It stays in the server-side <code>.env</code>, and the
          proxy attaches it to each call.
        </p>
      </form>
    </details>
  );
}
