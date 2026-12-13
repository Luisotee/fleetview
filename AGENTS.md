<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# AGENTS.md

Guidance for Antigravity (`agy`) and Claude Code (`claude`) in this repository. Keep both `AGENTS.md` and `CLAUDE.md` updated with important changes, and keep `AGENTS.md` strictly under 24 KB (`24,000` bytes) so `agy` never truncates it.

> Before writing code that touches the App Router, Server Actions,
> `params`/`searchParams`, fetching/caching, or config, read the relevant guide
> under `node_modules/next/dist/docs/`. For any other library (Drizzle,
> shadcn/Base UI, Zod, qrcode), pull current docs via the **context7** MCP
> (`resolve-library-id` → `query-docs`) instead of relying on memory.

## What this is

FleetView is an internal control plane for a fleet of independently deployed
chat-agent bots (WhatsApp/Telegram AI assistants). Each bot is a separate
deployment exposing the same authenticated `/admin/*` HTTP contract. FleetView
keeps an encrypted **registry** of bots (name, base URL, API key, channels) in
Postgres and talks to each bot **server-side** to show health, conversations,
knowledge base, prompt, and runtime settings, and to drive WhatsApp pairing.

Dashboard auth is **Better Auth** (`lib/auth.ts`); see **Auth** below.
`lib/current-user.ts` is the one seam that resolves the session into a
`CurrentUser` (`getCurrentUser` / `getCurrentUserOrNull` / `requireAdmin`) for the
audit-log actor, the top bar, and admin-gated actions. Do not scatter "current
user" assumptions elsewhere.

## Backend contract source of truth

The bots are the **ai-boilerplate** project (sibling checkout; its location is in your
agent-mesh guidance, `mesh guidance`).
Consult it whenever you change the bot-API layer, because our Zod schemas must mirror
its serializers. Key files under `packages/ai-api/src/ai_api/`:
`routes/admin.py` (the `/admin/*` endpoints), `routes/health.py`,
`routes/knowledge_base.py`, `schemas.py` (response shapes), and
`runtime_config.py` (the settings **REGISTRY**, authoritative for setting keys,
types, `hot`/`secret`/`choices`). See also its own `AGENTS.md` / `CLAUDE.md`. Real
deployments can drift from it (e.g. health lives on `/health`, not
`/health/ready`), so verify against the live bot and keep the boundary lenient where
needed.

## Commands

```bash
pnpm dev                 # dev server (Turbopack)
pnpm build               # production build — must pass; treat as the integration gate
pnpm lint                # eslint
pnpm exec tsc --noEmit   # typecheck (strict, no `any`); run after touching lib/*
pnpm test                # node:test unit tests (lib/**/*.test.ts)
pnpm run check:rules     # verify AGENTS.md stays <= 24,000 bytes

pnpm db:generate         # regenerate SQL migrations from lib/db/schema.ts
pnpm db:migrate          # apply drizzle/*.sql to DATABASE_URL (Neon)
pnpm db:push             # push schema directly (dev convenience)
pnpm db:studio           # Drizzle Studio
pnpm db:seed-admin       # bootstrap the first admin from SEED_ADMIN_* env (otherwise invite-only)
```

`pnpm test` runs `lib/**/*.test.ts` with `node:test` via tsx, under the
`react-server` condition so `server-only` modules import; mock bots by stubbing
`globalThis.fetch`. Keep tested logic out of `"use client"` files. The other gates are
`tsc --noEmit`, `pnpm lint`, and `pnpm build`. Drizzle config (`drizzle.config.ts`) loads
`.env.local` via dotenv.

CI lives in `.github/workflows/`: `ci.yml` runs on every PR and on push to `main`
(`pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm run check:rules`, `pnpm build` with
throwaway env, a gitleaks scan and a non-blocking `pnpm audit`), and `codeql.yml`
runs CodeQL for JavaScript/TypeScript. Dependabot (`.github/dependabot.yml`) groups
weekly minor/patch bumps. `dependency-refresh.yml` runs monthly (plus
`workflow_dispatch`): `pnpm update -r`, then the same lint/typecheck/rule-size/build
gates in-job (a GITHUB_TOKEN PR triggers no other workflows), opening one
`chore/dependency-refresh` PR; majors still come via Dependabot. Unit tests are not part of CI.

Required env (server-side only, never `NEXT_PUBLIC_*`): `DATABASE_URL` (Neon),
`FLEETVIEW_MASTER_KEY` (base64 32-byte AES key), `BETTER_AUTH_SECRET`, and
`BETTER_AUTH_URL`. Only `pnpm db:seed-admin` reads `SEED_ADMIN_*`. Bots are
added through the UI (**Connect bot**); the only seed is the first admin.

## The security invariant (this drives the architecture)

A bot's `X-API-Key` and the WhatsApp QR pairing payload must **never reach the
browser**. This is non-negotiable and explains the module layout:

- Every module that can see a decrypted key or call `/admin/*` starts with
  `import "server-only"`: `lib/db/*`, `lib/crypto.ts`, `lib/bot-api/*`,
  `lib/registry.ts`, `lib/access.ts`, `lib/fleet.ts`, `lib/current-user.ts`, `lib/auth.ts`,
  `lib/actions/*`. Only Server Components, Server Actions and Route Handlers can
  reach them.
- Keys are encrypted at rest (AES-256-GCM, `lib/crypto.ts`); the DB stores only
  `ciphertext` + `iv` + `authTag`. Decryption happens only inside server modules,
  via `getBotConnection(id)`.
- Client-facing bot objects come from `toClientBot()` / the `Bot` type, which
  carry **no** key material. Never pass a `BotConnection` (or any decrypted value)
  into a client component's props.
- The QR is fetched server-side and rendered to an **SVG** in
  `app/api/bots/[botId]/connection/route.ts`; the raw pairing string is never
  serialized to the client, logged, or put in a URL.

The test for a new feature: could a key or QR end up in client props, a URL,
a log, or the client bundle? If yes, move that work server-side.

## RSC client/server split — the easy mistake

Client components (`"use client"`) **cannot** import runtime values from
`server-only` modules; doing so fails the build, and it has bitten us before.
**`lib/bots-shared.ts`** holds client-safe constants and types (`CHANNELS`,
`Channel`, `Bot`, `isChannel`, `hasBaileys`) with no `server-only` import, and
`lib/registry.ts` re-exports from it. Client components (forms, cards, admin
actions) import from `@/lib/bots-shared`, never from `@/lib/registry`. Put new
shared constants and types there, not in the server modules. Likewise
**`lib/auth-client.ts`** (the Better Auth React client) is the client-safe auth
entry: `"use client"` components import it, never `lib/auth.ts`.

## Bot-API boundary layer (`lib/bot-api/`)

All outbound bot calls go through here, and every response is validated at the
boundary, because we never trust the wire shape.

- `schemas.ts` — Zod schemas mirroring the bot contract. **Data endpoints are
  strict; health is intentionally lenient** (see below), because health is a
  best-effort signal and deployments drift.
- `client.ts` — `botFetch` (raw `Response`, injects `X-API-Key` unless
  `authExempt`, `AbortController` timeout, `cache: "no-store"`; throws
  `BotUnreachableError` only on transport/timeout) and `botFetchJson`
  (status check + `safeParse` → throws `BotApiError` / `BotContractError`).
  `tryBot(fn)` wraps a call into a `Result` so pages render graceful
  unreachable/contract/HTTP states instead of crashing. **Use it for reads in
  Server Components**; let Server Actions throw and surface errors via
  `useActionState`.
- `index.ts` — typed per-endpoint functions.

**Health tolerates deployment variants** (`getHealth`): it tries `/health`
first, falls back to `/health/ready`, and accepts the db key as `postgres` *or*
`database` and check values as string *or* boolean. A genuinely unreachable bot
makes `botFetch` throw (→ "Unreachable"); a reachable bot reporting no checks
renders as degraded. If a real bot's contract differs, prefer widening the
schema/normalizer here (with a comment) over loosening the strict data schemas.

## Data & registry

- `lib/db/index.ts` exposes `db` as a **lazy Proxy** so `next build` doesn't need
  `DATABASE_URL` at import time; it initializes (and throws if unset) on first
  use. `lib/db/schema.ts` defines `bots`, `botAccess`, `auditLog`, `promptVersions`
  (`section` null = a whole-prompt version; else the bot's prompt-section key).
- `lib/registry.ts` is the CRUD service: `listBots`/`getBot` (client-safe shapes),
  `getBotConnection` (decrypts the key, server only), `createBot`/`updateBot`
  (re-encrypts when a new key is supplied)/`deleteBot`, and `writeAudit`.
- `lib/actions/*` are the `"use server"` entry points (bots, connection, prompt,
  settings, kb, conversations, broadcasts, scheduled-sends, bug-reports, invites,
  members, locale).
  Each validates input with Zod, calls `lib/bot-api`, writes an audit row, and
  calls `revalidatePath(...)`. Audit `meta` must never contain a key. (`setLocale`
  is the exception: it is a personal preference, so it writes no audit row.)

## i18n (next-intl)

All UI copy is translated; no hard-coded user-facing strings. Locales live in
`messages/<code>.json` (`en` is the source of truth; also `es`, `pt` = pt-BR, `fr`,
`de`, `it`). `i18n/request.ts` resolves the locale from the `locale` cookie, else
`Accept-Language`, and sets a single request-time `now` so relative times don't
cause hydration mismatches. `lib/i18n-shared.ts` holds client-safe locale constants
(same pattern as `lib/bots-shared.ts`). Use `getTranslations` in server code and
`useTranslations` in client components.

- Server Action errors are localized: every Zod `.message` in an action is a
  **key under the `Errors` namespace**, passed straight to `t()`, never free text.
- After adding or changing keys in `messages/en.json`, run the **`i18n-translator`**
  subagent/skill (`.agents/skills/i18n-translator` for `agy`, `.claude/agents/` for Claude Code)
  to propagate them to every locale and keep key parity.

## Auth (Better Auth)

A single org ("Terra Krya", a constant, *not* the org plugin), invite-only,
email + password login (`signIn.email`; `/sign-in/username` is in `disabledPaths`).
Members still pick a username when they accept an invite; it identifies them on the
Members page but isn't used to sign in. Plugins: `username` + `admin` with custom
`admin`/`member` roles. Wiring:

- `lib/auth-options.ts` — shared factory `buildAuthOptions(db, { enableInviteGate })`:
  drizzle adapter, emailAndPassword, plugins, and the invite-only
  `databaseHooks.user.create` gate (rejects sign-ups with no valid pending
  invitation; stamps the invited role and marks it consumed). It is deliberately
  **not** `server-only`, so the standalone seed script can reuse it.
- `lib/auth.ts` (`server-only`) wraps the factory + `nextCookies()`. The route
  handler is `app/api/auth/[...all]/route.ts`.
- Schema: hand-written better-auth tables in `lib/db/auth-schema.ts` plus the custom
  `invitations` table, re-exported from `lib/db/schema.ts`. Mirror the *installed*
  version's fields by reading its source, because the CLI lags and can't load
  `server-only` modules.
- Invites are **copy-links** (there is no email service): `lib/actions/invites.ts` mints a
  one-time `/invite/<token>`; `lib/actions/members.ts` does role/remove/password
  resets via `auth.api.*`. Both follow the `lib/actions/bots.ts` contract
  (Zod i18n-key errors, `requireAdmin`, `writeAudit`, `revalidatePath`).
- First admin: `pnpm db:seed-admin` (gate off); every other account is invite-only.
- **Build gotcha:** `package.json` pins `pnpm.overrides.kysely` to `^0.28.5`,
  because better-auth bundles a kysely-adapter that breaks `next build` on kysely 0.29.

### Access control (who can reach which bot)

- **Admins** reach every bot. **Members** reach only the bots granted to them in the
  `bot_access` table (`userId` + `botId`, real FKs with cascade). No access reads
  as 404, the same as a missing bot.
- **`lib/access.ts`** is the one seam: `listVisibleBots` / `getVisibleBot` /
  `getAuthorizedConnection` (checks access *before* the key is decrypted). Pages,
  Server Actions (`getBotConnectionOr404` in `lib/actions/_shared.ts`), and
  `app/api/bots/*` route handlers must use these, never the unscoped registry
  `listBots`/`getBot`/`getBotConnection`, which are only for admin-gated code (e.g. the
  Members page bot picker). Each bot tab page checks access itself, because
  layouts and pages render in parallel.
- Admins set grants on the Members page (`setMemberBotAccessAction`) or at
  invite time (`invitations.botIds`, applied best-effort in `acceptInviteAction`;
  a failure is audited as `member.bot-access-failed` and never blocks sign-up).
  A role change clears the user's grants, so a demoted admin starts with no bots.
- Registry mutations (connect / edit / re-key / remove a bot) are **admin-only**
  (`requireAdmin` in `lib/actions/bots.ts`; the buttons are hidden for members).

## Routes & UI conventions

- Routes split into two groups, which don't change URLs: **`app/(app)/`** is the
  authenticated app, behind a session gate in `app/(app)/layout.tsx` (redirects to
  `/login`), with the `TopBar`; **`app/(auth)/`** holds the public `login` and
  `invite/[token]` screens. The root `app/layout.tsx` is a thin provider shell.
- `app/(app)/page.tsx` is the Fleet page (force-dynamic). `app/(app)/bots/[botId]/layout.tsx`
  is the detail shell; tabs are nested routes (`page.tsx`, `connection/`,
  `conversations/`, `broadcasts/`, `scheduled-sends/`, `bug-reports/`, `knowledge/`, `prompt/`, `settings/`). `app/(app)/members/` is
  the admin-only team page. The Connection tab renders only for bots with a Baileys
  WhatsApp channel (`hasBaileys`).
- Broadcasts (`/admin/broadcasts/*`, ai-boilerplate `routes/broadcasts.py`): the
  status/audience/platform/recipient-status enums are closed on both sides by
  contract; `pause_reason`/`error_code` stay open strings. A bot answering 404 on
  the list renders as "unsupported" (it predates the API). Create sends a
  client-minted `idempotency_key` per confirm step, so a timed-out send is safe to
  retry. Active broadcasts are polled via `getBroadcastAction` (the bot exempts
  that GET from rate limiting). Bot timestamps are naive UTC, so use `parseBotDate`.
  The tab renders times in the bot's `broadcast_timezone` (`pickTimeZone`, else UTC),
  never the server's zone. Running lanes show `next_send_at`/`waiting_for` (an open
  string here, though closed on the bot). The composer locks only for an active
  manual broadcast (`scheduled_send_id` null or absent).
- Scheduled sends (`/admin/scheduled-sends/*`, castanha-bot `routes/scheduled_sends.py`):
  status/content_type/audience/schedule-kind/run-status/trigger enums are closed; run
  `error`, preview `warnings` stay open. 404 on the list → "unsupported". A run delivers
  through a broadcast (`broadcast_id`). Create sends a client-minted `idempotency_key`.
  Times render in each send's `timezone`. An edit PATCHes, and a preview of a saved send
  overrides, only the changed fields (`changedFields`): any `schedule` the bot gets is
  recompiled in its current zone (a past one-time send then 422s). `region_filter: false`
  (bots without regions) hides the Regions field and the sample region; missing = shown. Validation (`lib/scheduled-sends-shared.ts`)
  mirrors the bot's limits; audit meta never carries the text or prompt.
- Bug reports (`/admin/bug-reports/*`, ai-boilerplate `routes/bug_reports.py`): source
  and status are closed enums by contract; `category`/`client_id`/`conversation_type`/
  `error_type` stay open. A 404 on the list renders as "unsupported". Reopening answers 409 when
  another open report already tracks the same error. `context` (the last chat messages)
  is `null` after the user's `/clean`. The Fleet card shows `open_bug_reports` from
  `/admin/overview` (absent on older bots). Audit meta never carries the note or
  context, because they can quote the user's chat.
- LlamaParse credits: `/admin/overview` may carry `llama_credits` `{remaining, reserve, resets_at, tier}`,
  `null` (no key / unreadable) or be absent (older bot): both render nothing. `remaining` 0 is real. The
  pool is one org shared by every bot with the same key. The Overview tab shows it; the Fleet card warns
  when `remaining <= reserve` (`isLlamaCreditsLow`). A malformed value parses to `null`, never failing the overview.
- Contact (`GET /contact`, public, no key): `{whatsapp, telegram}`, each null when
  unknown; the schema is lenient (extra keys stripped, http(s) URLs only). The detail
  header (phones: Overview hero) shows "Chat with the bot" split buttons
  (`components/bot/bot-contact.tsx`). Unreachable or 404 (older bot) renders nothing.
- Next 16: route `params` is a **Promise**, so `await` it. Pages doing live bot
  reads use `export const dynamic = "force-dynamic"`.
- shadcn here is the **base-nova** style, built on **Base UI** (`@base-ui/react`),
  **not Radix**. Components use `data-open`/`data-closed`, `onOpenChange`,
  `onCheckedChange`. `components/ui/*` are the generated primitives; the bespoke
  design system lives in `components/primitives.tsx`, `button.tsx`, `modal.tsx`,
  `icon.tsx`, and the CSS tokens/utility classes in `app/globals.css` (dark-only).
- The Settings UI is **data-driven** from `/admin/settings`: the control type follows the
  setting's `type`; `hot:false` → read-only "Needs redeploy"; `secret:true` →
  masked read-only; `source==="override"` → a per-row Reset (a DELETE, applied
  immediately). The global Save batches changes via PATCH. Bots with heartbeats add
  `GET /admin/processes` (Processes card) and per-setting `processes`/`restart_pending`.
- Prompt tab: bots with `/admin/prompt/sections` get three views (Effective from
  `/admin/prompt/effective`, Sections, legacy Whole prompt); older bots keep the whole
  editor. A section save sends the `default_hash` it loaded; a 409 or a `stale` section
  opens the diff (Use the default / Keep mine). There, `DELETE /admin/prompt` clears
  only the whole override, so Revert follows `whole_override`, not `is_overridden`, and versions
  record `wholeOverrideActive(prompt)` (`is_overridden` is also true when only sections apply).
  A 422 for an effective-prompt sample (no jid) is a "not available on this bot" note.

## Deliberately out of scope

Don't build these (explicitly excluded): uptime %, timeseries/sparklines,
incidents, latency graphs; unread badges, media markers/sizes on transcripts;
pages-per-doc / processing %; runtime model/temperature/token pickers; force-new-QR,
multi-device pairing, unlink/simulate; export/reindex/download.
