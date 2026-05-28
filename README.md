# FleetView

Internal control plane for a fleet of deployed chat-agent bots (WhatsApp/Telegram AI
assistants). FleetView holds an encrypted **registry** of bots (name, base URL, API key,
channels) and talks to each bot's authenticated `/admin/*` HTTP API to show live health,
conversations, knowledge base, prompt and runtime settings, and to drive WhatsApp pairing.

> **Auth is intentionally not built yet.** FleetView is internal-only for now; a Better Auth
> layer (single org, email invites) drops in later. The only seam prepared for it is
> `lib/current-user.ts` (a stubbed current user/org used for the audit-log actor + top bar).

## Stack
Next.js (App Router) · TypeScript (strict) · Tailwind v4 · shadcn/ui (Base UI) ·
lucide-react · Drizzle ORM · Neon Postgres · Zod · Sonner · `qrcode`.

## Security model (non-negotiable)
- **Bot API keys never reach the browser.** Every `/admin/*` call runs server-side
  (Server Components / Server Actions / Route Handlers). The modules that touch keys
  (`lib/db`, `lib/crypto`, `lib/bot-api`, `lib/registry`, `lib/actions/*`) all start with
  `import "server-only"`.
- **Keys are encrypted at rest** with AES-256-GCM using `FLEETVIEW_MASTER_KEY`
  (`lib/crypto.ts`). The DB stores only ciphertext + iv + authTag.
- **The WhatsApp QR pairing payload is rendered to an SVG server-side**
  (`app/api/bots/[botId]/connection/route.ts`) — the raw payload is never sent to the
  browser, logged, or placed in a URL.
- No `NEXT_PUBLIC_*` secrets, ever.
- Every bot-API response is validated with Zod at the boundary (`lib/bot-api/schemas.ts`);
  failures render graceful error states instead of crashing.

## Setup

1. **Install**
   ```bash
   pnpm install
   ```

2. **Env** — copy the example and fill it in (`.env.local` is gitignored):
   ```bash
   cp .env.local.example .env.local
   ```
   - `DATABASE_URL` — your Neon Postgres connection string.
   - `FLEETVIEW_MASTER_KEY` — base64 32-byte key. Generate one with:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     ```
   - `SEED_BOT_*` — a real deployed bot to register on first run (optional).

3. **Migrate the database**
   ```bash
   pnpm db:migrate        # applies drizzle/*.sql to Neon
   ```

4. **Seed a bot** (optional — you can also add bots from the UI)
   ```bash
   pnpm seed              # registers the SEED_BOT_* bot, encrypting its key
   ```

5. **Run**
   ```bash
   pnpm dev               # http://localhost:3000
   ```

## Scripts
| Script | Purpose |
|---|---|
| `pnpm dev` / `build` / `start` | Next.js dev / production build / serve |
| `pnpm lint` | ESLint |
| `pnpm db:generate` | Regenerate SQL migrations from `lib/db/schema.ts` |
| `pnpm db:migrate` | Apply migrations to `DATABASE_URL` |
| `pnpm db:push` | Push schema directly (dev convenience) |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm seed` | Register a bot from `SEED_BOT_*` |

## Screens
- **Fleet** (`/`) — bot cards with live Postgres/Redis health + lifetime totals; connect/edit/remove bots.
- **Bot detail** (`/bots/[id]`) — tabs:
  - **Overview** — totals, dependency status, registry/connection card (edit · re-key · remove).
  - **Connection** — WhatsApp QR pairing (polled); handles `qr` / `connected` / reconnecting / `unavailable`.
  - **Conversations** — read-only viewer, private/group, paginated list + transcript.
  - **Knowledge Base** — list / upload PDF / delete; shows `error_message` on failures.
  - **Prompt** — current vs default (`is_overridden`); Save = PUT, Revert = DELETE.
  - **Settings** — data-driven controls by type; hot/secret handling; per-row reset (DELETE) + batch PATCH; `whitelist_phones` chip editor.

## Architecture
```
app/                      routes (Server Components by default; tabs are nested routes)
  page.tsx                Fleet
  bots/[botId]/…          bot detail tabs
  api/bots/[botId]/connection  server-side QR proxy → SVG
components/               UI: bespoke design primitives + screen components
lib/
  db/                     Drizzle schema + lazy Neon client
  crypto.ts               AES-256-GCM encrypt/decrypt (server-only)
  bot-api/                Zod schemas + typed, validated bot HTTP client (server-only)
  registry.ts             bot CRUD over the DB (server-only)
  bots-shared.ts          client-safe constants/types (no secrets)
  actions/                Server Actions (prompt, settings, kb, bots, conversations)
  current-user.ts         auth stub (replace with Better Auth later)
  fleet.ts                fleet view assembly
```

## Deploy (Vercel + Neon)
Set `DATABASE_URL` and `FLEETVIEW_MASTER_KEY` as Vercel project env vars (server-side, not
`NEXT_PUBLIC`). Run `pnpm db:migrate` against the production DB. Note: Vercel Hobby is free
for personal/non-commercial use only — if these bots serve clients, use Pro or another host.
