// Users, sessions and the SQLite database. Server-side only: nothing here is
// ever imported by the browser bundle.
//
//   users(id, email, name, password_hash, created_at)
//
// Run on Node 24+ (`node:sqlite` is built in), or Node 22.5+ with
// --experimental-sqlite. Passwords are scrypt hashes; sessions are HMAC-signed
// cookies, so no session table has to be cleaned up.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Built into Node 24+, and into 22.5+ behind --experimental-sqlite.
let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  console.error('[auth] node:sqlite is not available. Use Node 24 or newer,');
  console.error('[auth] or Node 22.5+ started with --experimental-sqlite.');
  process.exit(1);
}

export const SAMPLE_ACCOUNT = {
  email: 'demo@mopane.ac.zw',
  password: 'hallucination',
  name: 'Demo student',
};

const COOKIE = 'hc_session';
const SESSION_DAYS = 7;
const LIMIT = { attempts: 8, windowMs: 5 * 60 * 1000 };
const BODY_LIMIT = 4096;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored = '') {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function sessionSecret(file = '.session-secret') {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const secret = randomBytes(32).toString('hex');
  writeFileSync(file, `${secret}\n`, 'utf8');
  return secret;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new Error('Body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Invalid JSON');
  }
}

function send(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function cookiesOf(header = '') {
  const jar = new Map();
  for (const part of String(header).split(';')) {
    const at = part.indexOf('=');
    if (at > 0) jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return jar;
}

/**
 * @param {{ file?: string, seed?: boolean }} options
 */
export function createAuth({ file = process.env.AUTH_DB || 'data/app.db', seed = true } = {}) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name          TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const secret = sessionSecret();
  const attempts = new Map();
  let seeded = false;

  const publicUser = (row) => (row ? { id: row.id, email: row.email, name: row.name } : null);

  function findByEmail(email) {
    return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email ?? '').trim()) ?? null;
  }

  function createUser({ email, name, password }) {
    const clean = String(email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw new Error('Enter a valid email address.');
    if (!name || String(name).trim().length < 2) throw new Error('Enter a name.');
    if (!password || String(password).length < 8) throw new Error('Use at least 8 characters.');
    if (findByEmail(clean)) throw new Error('That email is already registered.');
    const info = db
      .prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
      .run(clean, String(name).trim(), hashPassword(password));
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
  }

  if (seed && !db.prepare('SELECT COUNT(*) AS n FROM users').get().n) {
    createUser(SAMPLE_ACCOUNT);
    seeded = true;
  }

  const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');

  function sessionCookie(user) {
    const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
    const value = `${user.id}.${expires}`;
    const token = `${value}.${sign(value)}`;
    const secure = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${
      secure ? '; Secure' : ''
    }`;
  }

  const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

  function userFrom(req) {
    const token = cookiesOf(req.headers.cookie).get(COOKIE);
    if (!token) return null;
    const cut = token.lastIndexOf('.');
    if (cut < 1) return null;
    const value = token.slice(0, cut);
    const given = token.slice(cut + 1);
    const expected = sign(value);
    if (given.length !== expected.length) return null;
    if (!timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
    const [id, expires] = value.split('.');
    if (!id || !expires || Number(expires) < Date.now()) return null;
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id));
    return publicUser(row);
  }

  function tooMany(key) {
    const now = Date.now();
    const row = attempts.get(key);
    if (!row || row.resetAt < now) {
      attempts.set(key, { count: 1, resetAt: now + LIMIT.windowMs });
      return false;
    }
    row.count += 1;
    return row.count > LIMIT.attempts;
  }

  async function handle(req, res) {
    const path = String(req.url).split('?')[0];
    if (!path.startsWith('/api/auth')) return false;

    if (path === '/api/auth/me' && req.method === 'GET') {
      const user = userFrom(req);
      if (!user) send(res, 401, { detail: 'Not signed in' });
      else send(res, 200, { user });
      return true;
    }

    if (path === '/api/auth/login' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch (error) {
        send(res, 400, { detail: error.message });
        return true;
      }

      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const key = `${req.socket?.remoteAddress ?? 'local'}|${email}`;
      if (tooMany(key)) {
        send(res, 429, { detail: 'Too many attempts. Wait five minutes and try again.' });
        return true;
      }

      const row = findByEmail(email);
      if (!row || !verifyPassword(password, row.password_hash)) {
        send(res, 401, { detail: 'Email or password is wrong.' });
        return true;
      }

      attempts.delete(key);
      res.setHeader('set-cookie', sessionCookie(row));
      send(res, 200, { user: publicUser(row) });
      return true;
    }

    if (path === '/api/auth/logout' && req.method === 'POST') {
      res.setHeader('set-cookie', clearCookie());
      send(res, 200, { ok: true });
      return true;
    }

    send(res, 404, { detail: 'Unknown auth route' });
    return true;
  }

  return {
    db,
    seeded,
    handle,
    userFrom,
    createUser,
    findByEmail,
    login: (email, password) => {
      const row = findByEmail(email);
      return row && verifyPassword(password, row.password_hash) ? publicUser(row) : null;
    },
    sessionCookie,
    clearCookie,
    close: () => db.close(),
  };
}
