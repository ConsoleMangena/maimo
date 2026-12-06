// Sign-in calls. The session itself is an HttpOnly cookie, so the browser sends
// it automatically and no token is kept in JavaScript.

export const SAMPLE_ACCOUNT = {
  email: 'demo@mopane.ac.zw',
  password: 'hallucination',
};

async function call(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  return { ok: response.ok, status: response.status, data };
}

/** The signed-in user, or null when the cookie is missing or expired. */
export async function currentUser() {
  const { ok, data } = await call('/api/auth/me');
  return ok ? (data.user ?? null) : null;
}

export async function signIn(email, password) {
  const { ok, status, data } = await call('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (!ok) {
    throw new Error(data.detail || (status === 401 ? 'Email or password is wrong.' : 'Could not sign in.'));
  }
  return data.user;
}

export async function signOut() {
  await call('/api/auth/logout', { method: 'POST' });
}
