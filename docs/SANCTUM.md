# THE INNER SANCTUM

The member-only chamber of the [Abyssal Oath](/) — `/sanctum`.

Sworn members of the `abyssal-oath` GitHub organization only. Everything
verifies server-side; the browser is never trusted with a decision.

## What it is

- **Admission**: GitHub OAuth with a signed state bag, then the org check —
  `GET /orgs/abyssal-oath/members/{login}` against a fresh session. No
  membership ⇒ no session, ever.
- **Chamber**: chat rooms over server-sent events (`READY → delta frames`).
  History pages through `GET /api/messages`; POST via `/api/messages` with a
  per-session CSRF token, so the veil never lifts on its own.
- **Order roster**: `GET /api/members` merges real org membership with live
  presence (which members hold an unexpired, recently-touched session).

## Honest architecture

| Layer | File(s) | Notes |
| --- | --- | --- |
| env reader | `api/_lib/env.js` | fail-closed: reports missing variables, lowercases the org |
| security kernel | `api/_lib/security.js` | random token, HMAC/CSRF, state bag, GitHub App JWT |
| HTTP helpers | `api/_lib/http.js` | JSON body, cookies, redirect-map diffing, client key |
| sessions | `api/_lib/session.js` | 30-day sliding sessions with pepper-ed token hashes, CSRF HMAC |
| validation | `api/_lib/validate.js` | message/room/avatar restrictors; server-projected public messages |
| Neon store | `api/_lib/store.js` | PostgreSQL with `pg_notify` LISTEN for instant fan-out |
| GitHub | `api/_lib/github.js` | OAuth exchange, `/user`, installation tokens, membership verdicts |
| handlers | `api/_lib/handlers.js` | the whole flow's logic, test-runnable |
| runtime | `api/_lib/runtime.js` | lazy wiring; honest HTTP states when unset |

Sessions are stored server-side; browsers receive opaque cookies only.
CSRF pairs with the session and rotates on logout.

## Setup (operator)

1. **Neon Postgres** — create the database and run `db/schema.sql`.
2. **GitHub App** (org-level install) whose membership check reflects
   organization truth, or any OAuth App — see caveats below.
3. Deploy to Vercel with environment variables:

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Neon pooled connection |
| `NEON_DIRECT_URL` | direct driver URL (LISTEN mode) |
| `SESSION_SECRET` | ≥ 32 random bytes — rotates invalidate sessions |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | OAuth App credentials |
| `GITHUB_ORG` | `abyssal-oath` |
| `GITHUB_APP_ID` / `GITHUB_INSTALLATION_ID` / `GITHUB_APP_PRIVATE_KEY` | GitHub App (optional, private members) |

Without these, `/api/me` reports state `unconfigured` with its missing list,
and no chamber renders — the page never lies.

## Caveats (honest ones)

- Without the GitHub **App** installed, private membership cannot stand as
  proof — the roster then shows `membershipSource: "public"` and the
  every-6h recheck downgrades to anonymous evidence (best-effort).
- Rate limits are per-user (5 messages per minute with an anti-burst
  backstop) and per login rite (10 attempts per 10 minutes per client key).
- The full test suite lives in `tests/sanctum.test.mjs` — run with `npm test`.
