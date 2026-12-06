# Hallucination Hunt — claim checker

Paste an AI-written answer about university policy. The app splits it into claims and marks
each one **TRUE** or **FALSE**, quoting the clause that proves it.

Verdicts come from a rule-based matcher, not from an AI model: free, instant, and the same
answer every time. CAIMEX AI is optional and only *reviews* the verdicts.

The app ships with the real Stage 1 pack: Mopane University's **14 policies, 182 clauses and the
2026 Amendments Register**, plus the 20 labelled practice answers used to score it.

## Start it

**Double-click `start.cmd`.** It checks Node.js, installs the packages the first time,
builds the app, starts the server and opens http://localhost:8787 in your browser.
Keep the black window open while you use the checker. Close it to stop.

The first run asks for the CAIMEX key: Notepad opens `.env`, paste the key after
`CAIMEX_API_KEY=`, save, close Notepad. Nothing else to install or configure.

It also creates `data/app.db` and seeds the SQLite user table, so the sign-in screen accepts
`demo@mopane.ac.zw` / `hallucination` straight away.

For development:

```bash
npm install
npm run dev                  # http://localhost:5173
npm test                     # engine + 84 labelled claims, parser and corpus checks
npm run build && npm start   # production on http://localhost:8787
npm start                    # server only, after a build
```

## Signing in

Nothing shows until you sign in. Accounts live in SQLite (`data/app.db`), a session is an
HttpOnly cookie, and the AI review returns `401` to anyone without one.

**Sample account** — seeded on first boot, also printed on the login screen:

```text
email     demo@mopane.ac.zw
password  hallucination
```

The login card has a **Use the sample account** button, so a demo is one click.

**The table**

```sql
users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, password_hash TEXT, created_at TEXT)
```

Passwords are `scrypt` hashes with a random salt per user — never stored in plain text.

**Adding a user**

```bash
node -e "import('./auth.mjs').then(({ createAuth }) => {
  const auth = createAuth();
  auth.createUser({ email: 'registrar@mopane.ac.zw', name: 'Registrar', password: 'policy-2026' });
  auth.close();
})"
```

**Routes**

| Route | Method | Answer |
| --- | --- | --- |
| `/api/auth/login` | `POST` `{email, password}` | `200 {user}` + `Set-Cookie`, `401` on bad credentials, `429` after 8 tries in 5 minutes |
| `/api/auth/me` | `GET` | `200 {user}` or `401` |
| `/api/auth/logout` | `POST` | `200` + expired cookie |

**Settings**

| Name | Default | What it does |
| --- | --- | --- |
| `AUTH_DB` | `data/app.db` | where the SQLite file lives |
| `SESSION_SECRET` | generated into `.session-secret` | signs the session cookie |
| `COOKIE_SECURE=1` | off | adds `Secure` when you serve over HTTPS through a proxy |

Sessions last seven days. The database file and `.session-secret` are gitignored — they are
per-machine, not part of the repo.

**Node** — `node:sqlite` is built in from Node 24, so this project now needs **Node 24 or
newer** (Node 22.5+ also works when started with `--experimental-sqlite`).

## How a check works

Everything below runs in the browser tab: no network call, no model, no token cost, and the
same answer always earns the same verdicts.

```text
paste  →  split into claims  →  best clause per claim  →  amendment check
       →  contradiction check  →  TRUE / FALSE + quote  →  optional AI review
```

**1. The policy set becomes a list of versions.** Every clause is an entry. Every amendment in
the register becomes a second entry for the same clause, carrying its own `effective_from`.
The newest version is *operative*; the older ones are *superseded* and remember which register
item replaced them.

**2. The answer is cut into claims.** One claim per line and per sentence. Bullets, `*`, `-`,
`1.` numbering and pasted headings are stripped. Fragments shorter than three words and
questions are dropped, so the verdict list stays meaningful. (`splitClaims()` in
`src/lib/text.js`.)

**3. Each claim is compared with every clause.** Text is lowercased, split into words,
stopwords removed and lightly stemmed (`policies` → `policy`, `days` → `day`). Rare words count
more than common ones (IDF). The score is a cosine over those weights, plus a small bonus for
shared two-word phrases, capped at 0.15. (`scoreDoc()` in `src/lib/engine.js`.)

**4. Three guards stop confident nonsense.**

- The score must reach `MIN_SUPPORT` (0.18), or nothing in the set is on topic.
- The winning clause must share at least one of the claim's most distinctive words. A shared
  number alone — "20 items" against "20 working days" — can never carry a verdict.
- `COVERAGE_MIN` (0.38) of the claim's distinctive wording must actually appear in the clause.
  This is what catches invented extras: *"the clinic offers free contraceptive services at
  weekends"* matches the clinic clause, but the clause never says it.

**5. Amendments are tested before the verdict.** If the best *superseded* version scores 0.04
higher than the best *operative* one, the claim is repeating a replaced rule: **FALSE**, with
the current text quoted. When both versions are the same clause the reason is specific — *the
claim says 12 characters; clause 9.4 says 14 characters* — instead of a vague mention of the
register.

**6. A cited section is verified.** Claims often end with "(Section 2.8)". That number is part
of the claim: if the wording matches another clause by 0.06 more, the verdict is **FALSE** with
*"Section 2.8 does not say this; the rule is in clause 2.11"*. Right rule under the wrong number
is an error, and the checker says so.

**7. The governing sentence is compared with the claim.** The clause is searched for the one
sentence closest to the claim, then these contradictions are tested in order:

| Test | A FALSE claim looks like |
| --- | --- |
| Negation | clause forbids it, claim allows it — or the reverse |
| Exemption | claim says "limits do not apply", clause applies a limit |
| Named body | claim says the Finance Committee decides, clause says the Bursar |
| Narrowing | claim says "only for damage they cause", clause charges for all damage |
| Percent, credits, words | `50%` vs `60%`, `120` vs `150 credits` |
| Time | `7 days` vs `48 hours`, `90 minutes` vs `the first hour` |
| Money | `USD 300` vs `USD 150`, `USD 0.20` vs `USD 0.50` |
| Clock and dates | `18:00` vs `17:00`, `15 January` vs `1 November` |
| Distance | `200 km` against the clause's own threshold |
| Modal force | claim says "must", clause says "may" — or the reverse |

If none fires, the claim is **TRUE** and that sentence is quoted. Confidence is read off the
score: high at 0.45 and above, medium from 0.28, low below.

**Correcting a hallucination.** Every FALSE claim carries a **Correct this claim** button that
opens the sentence the clause actually states, with **Copy correction** — the quote is the fix,
nothing is generated. When no clause supports the claim at all, the button says so and tells you
to delete it. Above the list, **Correct the answer** rebuilds the whole answer: TRUE claims stay
verbatim, FALSE claims are replaced by their clause sentence, unsupported ones are dropped, and
**Copy corrected answer** takes the result away.

**When nothing matches**, the verdict is **FALSE** with *no support* and the nearest clause
shown as context — never a made-up citation.

## The data pack

`data/Hallucination-Hunt/Stage1-Tertiary-Hallucination-Hunt/` holds the competition pack, unchanged:

```text
mopane_university_policies_2026.pdf   the same policies as one document
policies_text/                        14 policies as markdown + the Amendments Register
practice_items.jsonl                  20 answers with their claims, plus the question
practice_labels.csv                   each claim: supported / unsupported, the clause, the error type
```

The app does not read those files at runtime — it reads `data/policies.json` and
`data/amendments.json`, generated from them:

```bash
node scripts/ingest.mjs      # 14 documents, 182 clauses, 12 amendments
node scripts/eval.mjs        # score against the 84 labelled claims
```

`ingest.mjs` turns each numbered section (`## 2.5 …`) and bold statement (`**2.5** …`) into a
clause, then applies every register item to the clause it names: A2 replaces "50%" with "60%" in
2.4, A7 replaces "12" with "14" in 9.4, and so on. The amended wording becomes the operative
version, exactly as the register requires.

The policies are **bundled** — the app has no upload box and no editor, so the judge cannot
change the rules mid-demo. To change a policy: edit the markdown in `policies_text/`, run
`node scripts/ingest.mjs`, then `npm run build`.

The answer box carries six example bubbles instead of one sample dump, one per verdict path:
*Supported rule* (TRUE), *Wrong clause* (FALSE — misattributed), *Out of date* (FALSE —
superseded), *Wrong time* (FALSE — 18:00 against 17:00), *Invented rule* (FALSE — no support) and
*Whole answer* (5 claims, 4 TRUE, 1 FALSE). Each click fills the box and checks it, so a demo
never waits on a paste. Four bubbles fit on one line; **Show 2 more** reveals the rest and
**Show fewer** folds them back, so adding a seventh example needs no layout work.

### How well it does

`node scripts/eval.mjs` on the 84 labelled claims:

| Bucket | Right | Share |
| --- | --- | --- |
| supported | 49/49 | 100% |
| invented | 7/7 | 100% |
| misattributed | 6/6 | 100% |
| superseded | 4/4 | 100% |
| wrong_value | 17/18 | 94% |
| **all** | **83/84** | **99%** |

The one miss is *"ZiG payments are converted … on the first day of the semester"*: the clause
says *"on the date the payment is received"*, which differs in meaning but shares every word, and
nothing in the number, date or negation checks can see it. `npm test` fails if the score drops
below 95%.

## Where your data lives

| What | Where | Kept after reload |
| --- | --- | --- |
| Policies and register | bundled at build time from `data/policies.json` and `data/amendments.json` | they never change |
| Accounts and password hashes | `data/app.db` (SQLite) | yes |
| Session | HttpOnly cookie `hc_session`, signed with `.session-secret` | 7 days |
| Connection settings (route, agent id, model) | `localStorage` key `hc.agent.v1` | yes |
| The answer you pasted | the page's memory only | no |
| CAIMEX key | `.env`, on the server | yes, by design |

Nothing is uploaded and nothing about the answer is stored: the paste box is checked in the tab
and forgotten when you reload.

## How the AI part works

The AI never decides a verdict. It is a second pair of eyes on the verdicts already on screen.

**What is sent** — one request per checked answer, and only what is needed to check our work:

```json
[{ "id": "claim-0",
   "claim": "Late work is penalised 5% of the total mark per working day.",
   "verdict": "FALSE",
   "clause": "Academic regulations 4.2",
   "quote": "…capped at a total of 10% of the available mark…" }]
```

**What is asked** — audit each item against the quoted clause, answer in JSON only:
`[{"id":"claim-0","agree":true,"note":"one short sentence"}]`.

**What comes back** — how many verdicts it agrees with, the disagreements with their notes, the
model that served the request, and the cost from the `x-caimex-cost-usd` response header. If
the reply is not JSON, the raw text is shown rather than a fabricated result. One review costs
well under a cent.

**What it cannot do** — it sees only the clause the checker picked, not the whole set, so it
cannot reach for an older version of a rule. Amendment handling stays in the checker.

### The two routes

| Route | Call | Paid from | Returns |
| --- | --- | --- | --- |
| `gateway` (default) | `POST /v1/chat/completions` with `model: caimex/auto` | gateway credit | a chat completion |
| `agent` | `POST /v1/assistants/<agentId>/run` with `{"input": "…"}` | workspace balance | the assistant's reply |

The **agent** route calls the assistant you built on CAIMEX: whatever knowledge and
instructions you attached to it in the dashboard is what answers. The **gateway** route
ignores the assistant and talks to the model directly — the cheap path on ordinary credit.

Both are switched in the **Connection** card — its own card above the answer box, always
visible, no rebuild needed. *Test connection* reads the agent's name and model back
(`GET /v1/assistants/<id>`) or counts the models the key can reach (`GET /v1/models`). The
choice is remembered in the browser; `.env` only supplies the starting values:

| `VITE_CAIMEX_MODE` | Endpoint |
| --- | --- |
| `chat` (default) | `/v1/chat/completions` |
| `run` | `/v1/assistants/:id/run` — the agent |

`VITE_CAIMEX_AGENT_ID` and `VITE_CAIMEX_MODEL` set the defaults for the other two fields.

### Where the key stays

```text
browser  →  /api/v1/…  →  server.mjs  →  https://api.caimex.ai/v1/…
                            + Authorization: Bearer <key from .env>
```

The browser never receives the key, which is why it is not editable in the Connection card:
only the proxy attaches it, server-side. `server.mjs` proxies `/api/v1/*` and serves everything
else as static files; it refuses to start when `.env` has no key. `npm run dev` uses the same
proxy through `vite.config.js`. Keep `.env` out of git — it is already listed in `.gitignore`.

### When the AI is unavailable

The checker needs no credit. With an empty workspace balance the agent route answers
`HTTP 402`, the panel shows that in red, and nothing else changes: verdicts and quotes keep
working.

## Creating the agent from scratch

You only need this if you are building the assistant yourself instead of using an existing one.
Everything here happens on the CAIMEX site; the app just needs the Agent ID afterwards.

### Fields to fill

| Field on the Build page | What to enter |
| --- | --- |
| **Name** | `Hallucination Checker` — this is what *Test connection* shows |
| **Description** | `Audits claims against the quoted policy clause.` (optional, helps you pick it later) |
| **Model** | any chat model on the workspace, e.g. `Caimex2/deepseek-ai/DeepSeek-V4-Flash` |
| **Instructions** | the block below, pasted whole |
| **Knowledge** (optional) | the 14 policy files and the Amendments Register |
| **Temperature, limits** | leave the defaults — the app wants JSON, not creativity |

The knowledge files are a convenience: the agent can look up a clause while it thinks. It never
searches them itself for a verdict, because the app sends the exact clause text with every
request and the checker has already chosen it.

### Instructions to paste

```text
You audit a university policy claim checker. You never decide verdicts yourself and you never
search for policy text.

Each request contains a JSON array. Each item is one claim from a student answer:
  id      - the claim id, keep it unchanged
  claim   - the sentence being checked
  verdict - TRUE or FALSE, as decided by the checker
  clause  - the policy clause it relied on, e.g. "Academic regulations 4.2"
  quote   - the exact clause text it relied on

For every item decide one thing: does the quoted text actually support that verdict for that
claim?

- agree: true  - the quote supports the verdict, or it leaves the question genuinely open
- agree: false - the quote does not settle it, it contradicts the verdict, or the wrong rule
  was used (for example an older rule that an amendment has replaced)

Judge only the text you are given. Do not use outside knowledge of university policy, do not
invent clause numbers, and do not propose a different quote.

Reply with a JSON array and nothing else: no prose, no code fences, one object per item in the
same order as the input.

[{"id":"claim-0","agree":true,"note":"one short sentence"}]

Keep note under 20 words. Leave it empty when you agree.
```

### What to copy into the app

| Value | Where to find it | Where it goes |
| --- | --- | --- |
| **Agent ID** | the Build page, or the widget URL `…/widget/agents/<agent-id>?name=…` | Connection card → **Agent ID** |
| **API key** | workspace API access | `.env` → `CAIMEX_API_KEY=` — never the page |
| **Route** | — | Connection card → **Route** → *Agent* |
| **Balance** | workspace billing | the agent route spends workspace balance, not gateway credit |

Without a balance the agent route answers `HTTP 402`; the gateway route still works. Never paste
the key into the widget URL or into the page: a key in a query string is readable by anyone who
opens the page source.

### Check that it worked

1. Connection card → **Test connection** → `Connected · <your name> · <model>`.
2. Tap an example bubble — *Supported rule*, *Wrong clause*, *Out of date*, *Wrong time*,
   *Invented rule* or *Whole answer*. No AI involved, so this must work first.
3. **Review with CAIMEX** → a count of agreements, not an error.
4. If step 3 says `HTTP 402`, top up the workspace or switch the route to gateway.

The app ships with a default Agent ID in `src/lib/settings.js`. After creating a new agent, paste
its id into the Connection card (it is remembered in the browser), or set `VITE_CAIMEX_AGENT_ID`
in `.env` to make it the default for everyone.

## Deploy on cPanel (`maimo.eineva.co.zw`)

The whole backend is one Node process: it serves the built files and proxies the API. cPanel runs
it through Passenger, under **Setup Node.js App** in the Software section.

### Before you start

- The plan must offer **Setup Node.js App**. Without it, upload `dist/` on its own into the
  subdomain's document root: the checker works, only the AI review needs the proxy.
- Use the **subdomain root** (`https://maimo.eineva.co.zw`). Built asset paths start with
  `/assets/…`, so the app cannot live in a subfolder such as `eineva.co.zw/maimo`.
- **Never upload `.env`.** The key belongs in cPanel's environment variables, outside the web root.

### 1. Create the subdomain in cPanel

1. Open cPanel -> **Domains** -> **Create A New Domain**.
2. Enter `maimo.eineva.co.zw` and leave **Share document root** unchecked (so it gets its own
   folder, outside `public_html`).
3. Ensure DNS points `maimo.eineva.co.zw` to the server and run **SSL/TLS Status** (AutoSSL) so
   `https://maimo.eineva.co.zw` serves over HTTPS.

### 2. Get the code onto the server

Clone the repository into `~/maimo` (via cPanel **Git™ Version Control** or SSH):

```bash
git clone https://github.com/ConsoleMangena/maimo.git ~/maimo
```

Or upload everything except `node_modules/`, `dist/`, `.git/`, `.env` and `*.zip` into `~/maimo`:

```text
index.html  package.json  package-lock.json  vite.config.js  server.mjs
src/  data/  scripts/
```

Add `dist/` too if you build on your machine with `npm run build`; otherwise build it on the
server in step 3.

### 3. Create the Node.js application

1. cPanel -> **Setup Node.js App** -> **Create application**.
2. Fill in:

   | Field | Value |
   | --- | --- |
   | Node.js version | 24 or newer — the SQLite login needs `node:sqlite` |
   | Application mode | Production |
   | Application root | `maimo` (the folder you cloned or uploaded into) |
   | Application URL | `maimo.eineva.co.zw` (leave the path box empty so it serves at `/`) |
   | Application startup file | `server.mjs` |

3. Install and build. With a terminal, run the `source …nodevenv…` line the panel prints, then:

   ```bash
   cd ~/maimo
   npm ci
   npm run build
   ```

   Without a terminal: click **Run NPM Install** in the panel and upload the `dist/` folder built
   on your machine.

4. In **Environment variables**, add:

   | Name | Value |
   | --- | --- |
   | `CAIMEX_API_KEY` | your workspace key |
   | `VITE_CAIMEX_MODE` | `chat` (optional, only read while building) |
   | `AUTH_DB` | `data/app.db` in the app root, or an absolute path outside it |
   | `SESSION_SECRET` | a long random string, so sessions survive a restart |
   | `COOKIE_SECURE` | `1`, since the site is served over HTTPS |

   The app writes `data/app.db` on first boot and seeds the sample account there. If the folder
   is not writable, point `AUTH_DB` at a path the account can write to.

5. **Restart** the application.

`server.mjs` listens on the `PORT` Passenger gives it — a port number or a socket path — and
falls back to 8787 when you run it locally.

### Check it

1. Open `https://maimo.eineva.co.zw` — the checker must load, no key involved.
2. Connection card -> **Test connection** -> `Connected · 3 models available on this key`.
3. Check claims, then Review with CAIMEX. `HTTP 402` means an empty workspace balance, not a
   broken deploy.

### Updating later

Pull (`git pull`) or upload the changed files into `~/maimo`, run `npm ci` (if `package.json`
changed) and `npm run build` (or upload the new `dist/`), then **Restart** in **Setup Node.js App**.

### When something is wrong

| Symptom | Cause |
| --- | --- |
| 503 or a Passenger error page | wrong startup file, or the app crashed — read `stderr.log` in `~/maimo` |
| Directory listing or cPanel default page on `maimo.eineva.co.zw` | **Application URL** path is not empty, or the subdomain was not created under **Domains** |
| Blank page, `/assets/…` 404 | served from a subfolder instead of the `maimo.eineva.co.zw` root |
| `CAIMEX_API_KEY is not set` in the log | environment variable missing, or no restart since adding it |
| `npm: command not found` | the virtualenv is not active — use the `source` line the panel prints |

## Tuning

The thresholds live in `src/lib/engine.js`: `MIN_SUPPORT` (how close a clause must be),
`AMENDMENT_MARGIN` (how much an older rule must win by), `MISATTRIBUTED_MARGIN` (how much a
different clause must win before a citation counts as wrong) and `COVERAGE_MIN` (how much of the
claim the clause must carry). They are tuned against the labelled pack: run
`node scripts/eval.mjs`, change one number, run it again. The misses are printed with the clause
they picked, so a regression is visible immediately.

## Files

```text
data/              Mopane pack (policies_text, practice items, labels) + generated corpus JSON
scripts/           ingest.mjs (pack → corpus JSON), eval.mjs (score the pack), tests
scripts/lib/       labels.mjs, the reader shared by eval and the engine test
src/checker/       Checker, LoginScreen, ClaimCard, AgentSettings, AiReview
src/lib/           engine, text, samples, caimex, settings, auth
auth.mjs           SQLite users, scrypt hashes and signed session cookies
server.mjs         production: sign-in routes, built app, API proxy
start.cmd          double-click launcher: install, build, serve, open browser
.env.example       template for .env (key, route defaults)
```
