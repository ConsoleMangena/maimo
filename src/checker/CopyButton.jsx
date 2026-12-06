import { useState } from 'react';

/** Copies text, with a fallback for browsers without the clipboard API. */
export default function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setDone(true);
    }
    setTimeout(() => setDone(false), 1600);
  }

  return (
    <button type="button" className="button button--ghost button--small" onClick={copy}>
      {done ? 'Copied' : label}
    </button>
  );
}
