// Assertions for the SQLite login: hashing, sessions and the HTTP routes.
// Run: node scripts/test-auth.mjs
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuth, hashPassword, verifyPassword, SAMPLE_ACCOUNT } from '../auth.mjs';

let failures = 0;
function check(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`,
  );
}

function fakeResponse() {
  return {
    status: null,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status;
      // Node keeps headers set with setHeader() and lets writeHead() override
      // only the names it repeats.
      this.headers = { ...this.headers, ...(headers ?? {}) };
      return this;
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body) {
      this.body = body ?? '';
    },
  };
}

function fakeRequest({ url, method = 'GET', cookie, body }) {
  return {
    url,
    method,
    headers: cookie ? { cookie } : {},
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  };
}

const cookieOf = (response) => String(response.headers['set-cookie'] ?? '').split(';')[0];

const dir = mkdtempSync(join(tmpdir(), 'hc-auth-'));
const auth = createAuth({ file: join(dir, 'test.db') });

// hashing
const stored = hashPassword('correct horse');
check('hash verifies', verifyPassword('correct horse', stored), true);
check('wrong password fails', verifyPassword('correct hors', stored), false);
check('garbage hash fails', verifyPassword('anything', 'nonsense'), false);

// seed
check('sample account seeded', auth.findByEmail(SAMPLE_ACCOUNT.email)?.name, SAMPLE_ACCOUNT.name);
check('sample login works', auth.login(SAMPLE_ACCOUNT.email, SAMPLE_ACCOUNT.password)?.email, SAMPLE_ACCOUNT.email);
check('sample login is case folding', auth.login('DEMO@Mopane.ac.zw', SAMPLE_ACCOUNT.password)?.email, SAMPLE_ACCOUNT.email);
check('wrong password rejected', auth.login(SAMPLE_ACCOUNT.email, 'nope'), null);

// routes
const me = fakeResponse();
await auth.handle(fakeRequest({ url: '/api/auth/me' }), me);
check('me without cookie', me.status, 401);

const login = fakeResponse();
await auth.handle(
  fakeRequest({
    url: '/api/auth/login',
    method: 'POST',
    body: { email: SAMPLE_ACCOUNT.email, password: SAMPLE_ACCOUNT.password },
  }),
  login,
);
check('login status', login.status, 200);
check('login returns the user', JSON.parse(login.body).user.email, SAMPLE_ACCOUNT.email);
check('login sets an HttpOnly cookie', /HttpOnly/.test(login.headers['set-cookie']), true);

const cookie = cookieOf(login);
const signedIn = fakeResponse();
await auth.handle(fakeRequest({ url: '/api/auth/me', cookie }), signedIn);
check('me with cookie', signedIn.status, 200);
check('me returns the name', JSON.parse(signedIn.body).user.name, SAMPLE_ACCOUNT.name);

const forged = fakeResponse();
await auth.handle(fakeRequest({ url: '/api/auth/me', cookie: `${cookie}forged` }), forged);
check('forged cookie rejected', forged.status, 401);

const wrong = fakeResponse();
await auth.handle(
  fakeRequest({ url: '/api/auth/login', method: 'POST', body: { email: SAMPLE_ACCOUNT.email, password: 'bad' } }),
  wrong,
);
check('bad login status', wrong.status, 401);
check('bad login has no cookie', wrong.headers['set-cookie'], undefined);

const out = fakeResponse();
await auth.handle(fakeRequest({ url: '/api/auth/logout', method: 'POST', cookie }), out);
check('logout clears the cookie', /Max-Age=0/.test(out.headers['set-cookie']), true);

// users
const users = auth.db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
check('one user in the table', users, 1);
const created = auth.createUser({ email: 'lecturer@mopane.ac.zw', name: 'Lecturer', password: 'policy-2026' });
check('created user', created.email, 'lecturer@mopane.ac.zw');
check('created user can log in', auth.login('lecturer@mopane.ac.zw', 'policy-2026')?.name, 'Lecturer');

let duplicate = null;
try {
  auth.createUser({ email: 'lecturer@mopane.ac.zw', name: 'Again', password: 'policy-2026' });
} catch (error) {
  duplicate = error.message;
}
check('duplicate email rejected', duplicate, 'That email is already registered.');

let short = null;
try {
  auth.createUser({ email: 'short@mopane.ac.zw', name: 'Short', password: '123' });
} catch (error) {
  short = error.message;
}
check('short password rejected', short, 'Use at least 8 characters.');

auth.close();

if (failures) {
  console.error(`\n${failures} auth check(s) failed`);
  process.exit(1);
}
console.log('\nALL PASS · auth checks');
