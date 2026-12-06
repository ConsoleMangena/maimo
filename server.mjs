// Zero-dependency production server: serves the built React app, handles the
// sign-in routes from auth.mjs and proxies /api/v1/* to the CAIMEx API,
// attaching the key server-side.
//
// The key is read from the environment (node --env-file=.env) and is never
// written into a response, so the browser bundle cannot leak it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { createAuth, SAMPLE_ACCOUNT } from './auth.mjs';

// cPanel/Passenger can pass a socket path instead of a port number, so keep the
// raw value and only convert it when it really is numeric.
const RAW_PORT = process.env.PORT;
const PORT =
  RAW_PORT === undefined || RAW_PORT === ''
    ? 8787
    : /^\d+$/.test(RAW_PORT)
      ? Number(RAW_PORT)
      : RAW_PORT;
const KEY = process.env.CAIMEX_API_KEY;
const UPSTREAM = 'https://api.caimex.ai';
const DIST = resolve(process.cwd(), 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

if (!KEY) {
  console.error('[server] CAIMEX_API_KEY is not set. Refusing to start without it.');
  process.exit(1);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function proxy(req, res) {
  // /api/v1/chat/completions -> https://api.caimex.ai/v1/chat/completions
  const target = UPSTREAM + req.url.replace(/^\/api/, '');

  try {
    const body = await readBody(req);
    const upstream = await fetch(target, {
      method: req.method,
      headers: {
        'content-type': req.headers['content-type'] || 'application/json',
        authorization: `Bearer ${KEY}`,
      },
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });

    const headers = {
      'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    };
    const cost = upstream.headers.get('x-caimex-cost-usd');
    if (cost) headers['x-caimex-cost-usd'] = cost;

    res.writeHead(upstream.status, headers);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ detail: `Upstream request failed: ${error.message}` }));
  }
}

async function serveStatic(req, res) {
  // Strip query/hash, then resolve inside dist so ../ cannot escape it.
  const pathname = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  const relative = normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  let file = join(DIST, relative);

  if (!file.startsWith(DIST)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  // Dotfiles (.env, .git/… ) are never public, and extname() reports '' for
  // them, so they would otherwise look like SPA routes.
  if (relative.split(/[/\\]/).some((segment) => segment.startsWith('.'))) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  try {
    let data = await readFile(file);
    if (!extname(file)) {
      // SPA routes fall back to the shell.
      file = join(DIST, 'index.html');
      data = await readFile(file);
    }
    res.writeHead(200, {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      'cache-control': extname(file) === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    });
    res.end(data);
  } catch {
    // A missing asset is a 404; only extension-less paths are SPA routes.
    if (extname(relative)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    try {
      const shell = await readFile(join(DIST, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      res.end(shell);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found. Run "npm run build" first.');
    }
  }
}

const auth = createAuth();

createServer(async (req, res) => {
  // Sign in, sign out, "who am I" — handled before anything else.
  if (await auth.handle(req, res)) return;

  if (req.url.startsWith('/api/v1/')) {
    // The AI review spends workspace credit, so it needs a signed-in visitor.
    if (!auth.userFrom(req)) {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ detail: 'Sign in to use the AI review.' }));
      return;
    }
    proxy(req, res);
    return;
  }
  if (req.url.startsWith('/api/')) {
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ detail: 'Unknown API route' }));
    return;
  }
  serveStatic(req, res);
}).listen(PORT, () => {
  const where = typeof PORT === 'number' ? `http://localhost:${PORT}` : `socket ${PORT}`;
  console.log(`[server] ${where}  (proxy: ${UPSTREAM}/v1/*)`);
  console.log(`[auth]   users in ${process.env.AUTH_DB || 'data/app.db'}`);
  if (auth.seeded) {
    console.log(`[auth]   sample account ${SAMPLE_ACCOUNT.email} / ${SAMPLE_ACCOUNT.password}`);
  }
});
