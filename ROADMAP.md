# Juno Bot Roadmap

Planned features and the decisions behind them. Update this file as ideas change or ship.

## Shared foundation: profiles (Discord ↔ external accounts) — v1 built (Lichess)

One place where a Discord user's linked accounts live, so chess, AoC, and future features can all ask "who is this?". Built first for **Lichess** (chess is the priority), then AoC.

Status (2026-12-07): `/profile link lichess`, `/profile view`, and `/profile unlink` are built and tested on the dev bot. Next for profiles: AoC linking (below), then the AoC nickname/podium follow-up.

**Storage**

- SQLite via Node's built-in `node:sqlite` (Node 24; VM runs 24.14.1). No new dependency.
- Prod runs on a Google Cloud Compute Engine VM (persistent disk) as `juno.service` (systemd), deployed by `git pull` + restart (see DEVELOPMENT.md).
- DB path comes from `DATABASE_PATH` in `.env`. On the VM use an **absolute path outside the repo** (e.g. `/home/<user>/juno-data/juno.db`) so re-cloning can't delete it and systemd's working directory doesn't matter. Locally, default to a gitignored `data/juno.db`.
- Backups: GCE scheduled disk snapshots (no code needed).

**Schema: one generic table**

```
linked_accounts(discord_id, service, external_id, linked_at)
  PRIMARY KEY (discord_id, service)   -- one link per service per user
  UNIQUE (service, external_id)       -- an external account can't be claimed twice
```

New services need no schema change, just a new `service` value.

**Commands: `/profile`**

- `/profile link lichess <username>`: the bot replies (ephemeral) with a short code like `juno-7f3a` and a **Verify** button. The user pastes the code into their Lichess bio, clicks Verify, and the bot checks `GET https://lichess.org/api/user/<username>` → `profile.bio`. The code lives in the button collector's closure (10 min expiry); nothing is stored until verified. The Lichess `id` (lowercase) is stored, the styled `username` is displayed. The user can remove the code from their bio afterwards.
- `/profile view [@user]`: shows linked accounts (Lichess with live bullet/blitz/rapid/classical ratings, `?` = provisional).
- `/profile unlink <service>`.
- Later: `/profile link aoc <name>`, with the name autocompleted from leaderboard members (no verification possible; trust-based, protected by the UNIQUE rule).

**Code layout**

- `src/db/index.ts`: open the DB, create tables (schema version via `PRAGMA user_version`).
- `src/db/profiles.ts`: `getLink`, `setLink`, `removeLink`, `findDiscordUser`.
- `src/functions/lichess.ts`: Lichess API calls (reused by chess challenges).
- `src/commands/utility/profile.ts`: the command and Verify-button handling.
- First automated tests: `node:test` for `src/db/profiles.ts` and `src/functions/lichess.ts` (`npm test`).
- `src/scripts/db.ts`: `npm run db -- "<SQL>"` to inspect the database (also on the VM).

Learning bonus: the Verify button is the same Discord button mechanism the chess Accept/Decline needs.

## 1. Advent of Code 2026 tracker 🎄 — v1 built (`/aoc leaderboard`, `/aoc join`)

**Key insight:** the bot can't verify answers. Each AoC player gets a unique puzzle input, so answers differ per person. Instead, use an AoC **private leaderboard** and read its official JSON feed. Nobody has to self-report.

How it works:

- One person creates a private leaderboard on adventofcode.com and everyone joins it with the code.
- The bot fetches `https://adventofcode.com/2026/leaderboard/private/view/<id>.json` using that person's `session` cookie (stored in `.env` as `AOC_SESSION`, alongside `AOC_LEADERBOARD_ID`).
- AoC rules: fetch at most **once every 15 minutes**, cache the result, and send a descriptive `User-Agent` (for example the repo URL).

Commands and ideas:

- `/aoc leaderboard`: on-demand only, replies in whatever channel it's used in. Ranked by stars, ties broken by time (or AoC's own `local_score`). Shows a ⭐ grid per day and "last updated X min ago".
- `/aoc join`: replies with the leaderboard join code.
- Stretch: per-day breakdown (`/aoc day 3`), fastest solver of the day.

Gotchas: the session cookie expires after about a month; a JSON response with no members usually means the cookie is bad.

Decisions (2026-12-02):

- Private leaderboard created; ID `5880828`. The join code is kept in `.env` (`AOC_JOIN_CODE`), never committed.
- **No automatic posting.** The bot only fetches when someone runs the command. To respect AoC's 15-minute limit, the result is cached in memory; commands within 15 minutes of the last fetch reuse the cache.
- Settings from `.env`: `AOC_SESSION` (secret), `AOC_LEADERBOARD_ID`, `AOC_JOIN_CODE`. No channel ID needed.
- No database needed for AoC v1. Follow-up once profiles exist: show Discord nicknames in the grid and a 🥇🥈🥉 podium with non-pinging mentions below it (mentions don't render inside code blocks).
- The bot is only used in one server, so hardcoded server-specific IDs are fine in general; `.env` is only for secrets and things that differ between local testing and the host.

## 2. Chess challenges ♟️ (Lichess) — next up

**Phase 1: challenges, no account linking needed**

- `/chess challenge @user [time control]` posts a challenge with **Accept / Decline** buttons (discord.js buttons; only the challenged user can click them; expires after a few minutes).
- On Accept, the bot calls Lichess's open challenge API (`POST https://lichess.org/api/challenge/open`, no login needed) with the time control and posts the game link.

**Phase 2: use linked profiles** (linking itself is built in the profiles foundation above)

- With both players linked, the open challenge is restricted to them (`users=` param; the first username gets white), and the challenge message shows both ratings.

**Phase 3: results and stats**

- Poll the game when it finishes and post the result in the channel.
- Server chess leaderboard / head-to-head records stored in the database.

Rejected for now: full Lichess OAuth (per-user login tokens). It's more secure-token handling than the feature needs.

## Small fixes backlog

- Add tests for existing logic that has none: `meowify` (`src/functions/meowify.ts`) and AoC formatting/sorting (`src/functions/aoc.ts`). New logic should come with tests from now on.

- `/meowidi`: `SAMPLES_DIR` resolves outside the repo (`src/commands/fun/meowidi.ts:13`); should be `join(__dirname, 'assets', 'meowidi', 'samples')`. The truncation message also swaps the note counts.
- `npm run lint` only matches root `*.ts` files, so `src/` is never linted.
- `/randomping` replies `<@undefined>` when no one is online.
- `MessageHandler.execute` is typed as taking an interaction; it actually receives a `Message`.
