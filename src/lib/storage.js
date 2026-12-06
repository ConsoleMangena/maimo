const KEY = 'hc.corpus.v2';

export function loadStored() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.policies?.clauses?.length) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStored(corpus) {
  try {
    localStorage.setItem(KEY, JSON.stringify(corpus));
  } catch {
    // Private mode or full storage: the corpus still works for this session.
  }
}

export function clearStored() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
