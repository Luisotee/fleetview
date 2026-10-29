<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# AGENTS.md

This file provides guidance to Antigravity (`agy`) and Claude Code (`claude`) when working with code in this repository. Keep both `AGENTS.md` and `CLAUDE.md` updated with important changes; keep `AGENTS.md` strictly under 24 KB (`24,000` bytes) so `agy` never truncates it.

> This repo runs Next.js with breaking changes from training data. Before writing
> code that touches the App Router, Server Actions, `params`/`searchParams`,
> fetching/caching, or config, read the relevant guide under
> `node_modules/next/dist/docs/`. For any other library (Drizzle, shadcn/Base UI,
> Zod, qrcode), pull current docs via the **context7** MCP (`resolve-library-id`
> → `query-docs`) rather than relying on memory.

## What this is

FleetView is an internal control plane for a fleet of independently-deployed
chat-agent bots (WhatsApp/Telegram AI assistants). Each bot is a separate
deployment exposing an identical authenticated `/admin/*` HTTP contract. FleetView
keeps an encrypted **registry** of bots (name, base URL, API key, channels) in
Postgres and talks to each bot **server-side** to render health, conversations,
knowledge base, prompt, and runtime settings, and to drive WhatsApp pairing.

Dashboard auth is **Better Auth** (`lib/auth.ts`): a single org ("Terra Krya"),
**invite-only**, email + password login. `lib/current-user.ts` is the one seam that
resolves the session into a `CurrentUser` (`getCurrentUser` / `getCurrentUserOrNull`
/ `requireAdmin`) for the audit-log actor, the top bar, and admin-gated actions.
Do not scatter "current user" assumptions elsewhere. See **Auth** below.

## Backend contract source of truth

The bots are the **ai-boilerplate** project at `/home/ubuntu/projects/ai-boilerplate`.
Consult it whenever changing the bot-API layer — our Zod schemas must mirror its
serializers. Key files under `packages/ai-api/src/ai_api/`:
`routes/admin.py` (the `/admin/*` endpoints), `routes/health.py`,
`routes/knowledge_base.py`, `schemas.py` (response shapes), and
`runtime_config.py` (the settings **REGISTRY** — authoritative for setting keys,
types, `hot`/`secret`/`choices`). See also its own `AGENTS.md` / `CLAUDE.md`. Note real
deployments can drift from this (e.g. health lives on `/health`, not
`/health/ready`) — verify against the live bot and keep the boundary lenient where
needed.

## Commands

```bash
pnpm dev                 # dev server (Turbopack)
pnpm build               # production build — must pass; treat as the integration gate
pnpm lint                # eslint
pnpm exec tsc --noEmit   # typecheck (strict, no `any`); run after touching lib/*
pnpm run check:rules     # verify AGENTS.md stays <= 24,000 bytes

pnpm db:generate         # regenerate SQL migrations from lib/db/schema.ts
pnpm db:migrate          # apply drizzle/*.sql to DATABASE_URL (Neon)
pnpm db:push             # push schema directly (dev convenience)
pnpm db:studio           # Drizzle Studio
pnpm db:seed-admin       # bootstrap the first admin from SEED_ADMIN_* env (otherwise invite-only)
```

There is **no test runner configured**. The verification gates are `tsc --noEmit`,
`pnpm lint`, and `pnpm build`. Drizzle config (`drizzle.config.ts`) loads
`.env.local` via dotenv.

Required env (server-side only, never `NEXT_PUBLIC_*`): `DATABASE_URL` (Neon),
`FLEETVIEW_MASTER_KEY` (base64 32-byte AES key), `BETTER_AUTH_SECRET`, and
`BETTER_AUTH_URL`. `SEED_ADMIN_*` are read only by `pnpm db:seed-admin`. Bots are
added through the UI (**Connect bot**); the only seed is the first admin.

## The security invariant (this drives the architecture)

A bot's `X-API-Key` and the WhatsApp QR pairing payload must **never reach the
browser**. This is non-negotiable and explains the whole module layout:

- Every module that can see a decrypted key or call `/admin/*` starts with
  `import "server-only"`: `lib/db/*`, `lib/crypto.ts`, `lib/bot-api/*`,
  `lib/registry.ts`, `lib/access.ts`, `lib/fleet.ts`, `lib/current-user.ts`, `lib/auth.ts`,
  `lib/actions/*`.
  These are reachable only from Server Components / Server Actions / Route Handlers.
- Keys are encrypted at rest (AES-256-GCM, `lib/crypto.ts`); the DB stores only
  `ciphertext` + `iv` + `authTag`. Decryption happens only inside server modules
  via `getBotConnection(id)`.
- Client-facing bot objects come from `toClientBot()` / the `Bot` type, which
  carry **no** key material. Never pass a `BotConnection` (or any decrypted value)
  into a client component's props.
- The QR is fetched server-side and rendered to an **SVG** in
  `app/api/bots/[botId]/connection/route.ts`; the raw pairing string is never
  serialized to the client, logged, or put in a URL.

When adding a feature, the test is: could a key/QR end up in client props, a URL,
a log, or the client bundle? If yes, move that work server-side.

## RSC client/server split — the easy mistake

Client components (`"use client"`) **cannot** import runtime values from
`server-only` modules — doing so fails the build. This already bit us once. The
fix pattern is in place: **`lib/bots-shared.ts`** holds client-safe constants and
types (`CHANNELS`, `Channel`, `Bot`, `isChannel`, `hasBaileys`) with no
`server-only` import; `lib/registry.ts` re-exports from it. Client components
(forms, cards, admin actions) import from `@/lib/bots-shared`, never from
`@/lib/registry`. Keep new shared constants/types there, not in the server modules.
Likewise **`lib/auth-client.ts`** (Better Auth React client) is the client-safe
auth entry — `"use client"` components import it, never `lib/auth.ts`. The shared
config factory **`lib/auth-options.ts`** is deliberately not `server-only` so the
standalone seed script can reuse it.

## Bot-API boundary layer (`lib/bot-api/`)

All outbound bot calls funnel through here and every response is validated at the
boundary — we never trust the wire shape.

- `schemas.ts` — Zod schemas mirroring the bot contract. **Data endpoints are
  strict; health is intentionally lenient** (see below), because health is a
  best-effort signal and deployments drift.
- `client.ts` — `botFetch` (raw `Response`, injects `X-API-Key` unless
  `authExempt`, `AbortController` timeout, `cache: "no-store"`; throws
  `BotUnreachableError` only on transport/timeout) and `botFetchJson`
  (status check + `safeParse` → throws `BotApiError` / `BotContractError`).
  `tryBot(fn)` wraps a call into a `Result` so pages render graceful
  unreachable/contract/HTTP states instead of crashing — **use it for reads in
  Server Components**; let Server Actions throw and surface errors via
  `useActionState`.
- `index.ts` — typed per-endpoint functions.

**Health is deployment-variant-tolerant** (`getHealth`): it tries `/health`
first, falls back to `/health/ready`, and accepts the db key as `postgres` *or*
`database` and check values as string *or* boolean. A genuinely unreachable bot
makes `botFetch` throw (→ "Unreachable"); a reachable bot reporting no checks
renders as degraded. If you hit a real bot whose contract differs, prefer
widening the schema/normalizer here (with a comment) over loosening the strict
data schemas.

## Data & registry

- `lib/db/index.ts` exposes `db` as a **lazy Proxy** so `next build` doesn't need
  `DATABASE_URL` at import time — it initializes (and throws if unset) on first
  use. `lib/db/schema.ts` defines `bots`, `botAccess`, `auditLog`, `promptVersions`.
- `lib/registry.ts` is the CRUD service: `listBots`/`getBot` (client-safe shapes),
  `getBotConnection` (decrypts the key — server only), `createBot`/`updateBot`
  (re-encrypts when a new key is supplied)/`deleteBot`, and `writeAudit`.
- `lib/actions/*` are the `"use server"` entry points (bots, connection, prompt,
  settings, kb, conversations, broadcasts, bug-reports, invites, members, locale).
  Each validates input with Zod, calls `lib/bot-api`, writes an audit row, and
  `revalidatePath(...)`. Audit `meta` must never contain a key. (`setLocale` is the
  exception: a personal preference, so no audit row.)

## i18n (next-intl)

All UI copy is translated — no hard-coded user-facing strings. Locales live in
`messages/<code>.json` (`en` is the source of truth; also `es`, `pt` = pt-BR, `fr`,
`de`, `it`). `i18n/request.ts` resolves the locale from the `locale` cookie, else
`Accept-Language`, and sets a single request-time `now` (so relative times don't
hydration-mismatch). `lib/i18n-shared.ts` holds client-safe locale constants (same
pattern as `lib/bots-shared.ts`). Use `getTranslations` in server code and
`useTranslations` in client components.

- Server Action errors are localized: every Zod `.message` in an action is a
  **key under the `Errors` namespace**, passed straight to `t()` — never free text.
- After adding/changing keys in `messages/en.json`, run the **`i18n-translator`**
  subagent/skill (`.agents/skills/i18n-translator` for `agy`, `.claude/agents/` for Claude Code)
  to propagate them to every locale and keep key parity.

## Auth (Better Auth)

Single org ("Terra Krya", a constant — *not* the org plugin), invite-only,
email + password login (`signIn.email`). Members still pick a username when they
accept an invite; it identifies them on the Members page but isn't used to sign in.
Plugins: `username` + `admin` with custom `admin`/`member` roles. Wiring:

- `lib/auth-options.ts` — shared, **not** `server-only`, factory
  `buildAuthOptions(db, { enableInviteGate })`: drizzle adapter, emailAndPassword,
  plugins, and the invite-only `databaseHooks.user.create` gate (rejects sign-ups
  with no valid pending invitation; stamps the invited role + marks it consumed).
- `lib/auth.ts` (`server-only`) wraps the factory + `nextCookies()`;
  `lib/auth-client.ts` is the client-safe React client; route handler at
  `app/api/auth/[...all]/route.ts`.
- Schema: hand-written better-auth tables in `lib/db/auth-schema.ts` (mirror the
  *installed* version's fields by reading its source — the CLI lags and can't load
  `server-only` modules) plus the custom `invitations` table; re-exported from
  `lib/db/schema.ts`.
- Invites are **copy-links** (no email service): `lib/actions/invites.ts` mints a
  one-time `/invite/<token>`; `lib/actions/members.ts` does role/remove/password
  resets via `auth.api.*`. Both follow the `lib/actions/bots.ts` contract
  (Zod i18n-key errors, `requireAdmin`, `writeAudit`, `revalidatePath`).
- First admin: `pnpm db:seed-admin` (gate off); every other account is invite-only.
- **Build gotcha:** `package.json` pins `pnpm.overrides.kysely` to `^0.28.5` —
  better-auth bundles a kysely-adapter that breaks `next build` on kysely 0.29.

### Access control (who can reach which bot)

- **Admins** reach every bot. **Members** reach only bots granted to them in the
  `bot_access` table (`userId` + `botId`, real FKs with cascade). No access reads
  as 404, the same as a missing bot.
- **`lib/access.ts`** is the one seam: `listVisibleBots` / `getVisibleBot` /
  `getAuthorizedConnection` (checks access *before* the key is decrypted). Pages,
  Server Actions (`getBotConnectionOr404` in `lib/actions/_shared.ts`), and
  `app/api/bots/*` route handlers must use these, never the unscoped registry
  `listBots`/`getBot`/`getBotConnection` (those are only for admin-gated code, e.g. the
  Members page bot picker). Each bot tab page checks for itself
  (layouts and pages render in parallel).
- Grants are set by admins on the Members page (`setMemberBotAccessAction`) or at
  invite time (`invitations.botIds`, applied best-effort in `acceptInviteAction` —
  a failure is audited as `member.bot-access-failed`, never blocks sign-up).
  A role change clears the user's grants, so a demoted admin starts with no bots.
- Registry mutations (connect / edit / re-key / remove a bot) are **admin-only**
  (`requireAdmin` in `lib/actions/bots.ts`; the buttons are hidden for members).

## Routes & UI conventions

- Routes split into two groups (groups don't change URLs): **`app/(app)/`** is the
  authenticated app behind a session gate in `app/(app)/layout.tsx` (redirects to
  `/login`) with the `TopBar`; **`app/(auth)/`** holds the public `login` and
  `invite/[token]` screens; root `app/layout.tsx` is a thin provider shell.
- `app/(app)/page.tsx` — Fleet (force-dynamic). `app/(app)/bots/[botId]/layout.tsx`
  is the detail shell; tabs are nested routes (`page.tsx`, `connection/`,
  `conversations/`, `broadcasts/`, `bug-reports/`, `knowledge/`, `prompt/`, `settings/`). `app/(app)/members/` is
  the admin-only team page. The Connection tab only renders for bots with a Baileys
  WhatsApp channel (`hasBaileys`).
- Broadcasts (`/admin/broadcasts/*`, ai-boilerplate `routes/broadcasts.py`): the
  status/audience/platform/recipient-status enums are closed on both sides by
  contract; `pause_reason`/`error_code` stay open strings. A bot answering 404 on
  the list renders as "unsupported" (it predates the API). Create sends a
  client-minted `idempotency_key` per confirm step, so a timed-out send is safe to
  retry; active broadcasts are polled via `getBroadcastAction` (the bot exempts
  that GET from rate limiting). Bot timestamps are naive UTC — use `parseBotDate`.
- Bug reports (`/admin/bug-reports/*`, ai-boilerplate `routes/bug_reports.py`): source
  and status are closed enums by contract; `category`/`client_id`/`conversation_type`/
  `error_type` stay open. 404 on the list → "unsupported"; reopening answers 409 when
  another open report already tracks the same error. `context` (last chat messages)
  is `null` after the user's `/clean`. The Fleet card shows `open_bug_reports` from
  `/admin/overview` (absent on older bots). Audit meta never carries the note or
  context — they can quote the user's chat.
- Next 16: route `params` is a **Promise** — `await` it. Pages doing live bot
  reads use `export const dynamic = "force-dynamic"`.
- shadcn here is the **base-nova** style → built on **Base UI** (`@base-ui/react`),
  **not Radix**. Components use `data-open`/`data-closed`, `onOpenChange`,
  `onCheckedChange`. `components/ui/*` are the generated primitives; the bespoke
  design system lives in `components/primitives.tsx`, `button.tsx`, `modal.tsx`,
  `icon.tsx`, and the CSS tokens/utility classes in `app/globals.css` (dark-only).
- Settings UI is **data-driven** from `/admin/settings`: control type follows the
  setting's `type`; `hot:false` → read-only "Needs redeploy"; `secret:true` →
  masked read-only; `source==="override"` → per-row Reset (a DELETE, applied
  immediately), Global Save batches via PATCH.

## Deliberately out of scope

Don't build these (explicitly excluded): uptime %, timeseries/sparklines,
incidents, latency graphs; unread badges, media markers/sizes on transcripts;
pages-per-doc / processing %; runtime model/temperature/token pickers; force-new-QR,
multi-device pairing, unlink/simulate; export/reindex/download.
