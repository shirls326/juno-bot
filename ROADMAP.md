# Juno Bot Roadmap

Planned features and the decisions behind them. Update this file as ideas change or ship.

## Shared foundation: persistent storage

Both features below need to remember things between restarts (linked accounts, leaderboard snapshots, announced stars). The bot currently stores nothing.

- Plan: a small `src/db/` module using Node's built-in `node:sqlite` (Node 24, no extra dependency), with the database file gitignored.
- Open question: where is the bot hosted? Storage only works if the host keeps files on disk between restarts.

## 1. Advent of Code 2026 tracker 🎄 (time-sensitive: AoC runs Dec 1–12)

**Key insight:** the bot can't verify answers. Each AoC player gets a unique puzzle input, so answers differ per person. Instead, use an AoC **private leaderboard** and read its official JSON feed. Nobody has to self-report.

How it works:

- One person creates a private leaderboard on adventofcode.com and everyone joins it with the code.
- The bot fetches `https://adventofcode.com/2026/leaderboard/private/view/<id>.json` using that person's `session` cookie (stored in `.env` as `AOC_SESSION`, alongside `AOC_LEADERBOARD_ID`).
- AoC rules: fetch at most **once every 15 minutes**, cache the result, and send a descriptive `User-Agent` (for example the repo URL).

Commands and ideas:

- `/aoc leaderboard`: ranked by stars, ties broken by time (or AoC's own `local_score`). Shows a ⭐ grid per day.
- Automatic announcements in an AoC channel: "⭐⭐ jon finished day 3 (part 2 in 14m)".
- `/aoc link <aoc name>`: map AoC names to Discord users so announcements can @mention them.
- Stretch: daily "puzzle is live" ping, fastest-solver-of-the-day callout, end-of-event summary.

Gotchas: the session cookie expires after about a month; a JSON response with no members usually means the cookie is bad.

Decisions (2026-12-02):

- Private leaderboard created; ID `5880828`. The join code is kept in `.env` (`AOC_JOIN_CODE`), never committed, and shown by `/aoc join`.
- Announcements go to the existing 🎄advent-of-code-2026 channel, **batched**: one message per poll listing all new stars, so discussion isn't drowned out.
- All AoC settings (session, leaderboard ID, join code, channel ID) come from `.env`, so the local test bot can post to a test channel.
- v1 needs no database: the first fetch after startup is the baseline (no announcements), and later fetches are compared against it. Stars earned while the bot is restarting won't be announced, which is acceptable. `/aoc link` is deferred until storage exists.

## 2. Chess challenges ♟️ (Lichess)

**Phase 1: challenges, no account linking needed**

- `/chess challenge @user [time control]` posts a challenge with **Accept / Decline** buttons (discord.js buttons; only the challenged user can click them; expires after a few minutes).
- On Accept, the bot calls Lichess's open challenge API (`POST https://lichess.org/api/challenge/open`, no login needed) with the time control and posts the game link.

**Phase 2: profile linking**

- `/lichess link <username>`: verify ownership by asking the user to put a short code in their Lichess profile bio, then check it via `GET https://lichess.org/api/user/<username>`.
- With linked accounts, the open challenge can be restricted to the two players (`users=` param), and `/lichess profile @user` can show ratings.

**Phase 3: results and stats**

- Poll the game when it finishes and post the result in the channel.
- Server chess leaderboard / head-to-head records stored in the database.

Rejected for now: full Lichess OAuth (per-user login tokens). It's more secure-token handling than the feature needs.

## Small fixes backlog

- `/meowidi`: `SAMPLES_DIR` resolves outside the repo (`src/commands/fun/meowidi.ts:13`); should be `join(__dirname, 'assets', 'meowidi', 'samples')`. The truncation message also swaps the note counts.
- `npm run lint` only matches root `*.ts` files, so `src/` is never linted.
- `/randomping` replies `<@undefined>` when no one is online.
- `MessageHandler.execute` is typed as taking an interaction; it actually receives a `Message`.
