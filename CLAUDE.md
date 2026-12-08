# Juno Bot

A Discord bot (discord.js v14, TypeScript, Node 24+) for a friends' server, themed around Juno the cat. Authors: Shirley and Jon. Repo: https://github.com/shirls326/juno-bot

## Commands

- `npm start` — run the bot (`tsx src/index.ts`, no compile step)
- `npm run build` — type-check only (`tsc --noEmit`); run this to verify changes
- `npm run deploy-commands` — register slash commands with Discord (needed after adding/renaming a command or changing its options)
- `npm run apply-format` — prettier. A husky pre-commit hook runs prettier on staged files automatically.
- `npm test` — unit tests (`node:test`, every `src/**/*.test.ts`). New logic in `src/functions/` or `src/db/` should come with tests, including the sad paths. Discord-facing code is verified on a personal dev bot (see DEVELOPMENT.md).
- `npm run db -- "<SQL>"` — run one SQL statement against the bot's database (`--file <path>` for another file).

## Architecture

Everything is auto-discovered by filename at startup in `src/index.ts` — no registration lists to update.

- `src/commands/<category>/*.ts` — slash commands. Each exports `data` (a `SlashCommandBuilder`) and `execute(interaction)`. Files starting with `_` are skipped (used for WIP, e.g. `_dailychallenge.ts`).
- `src/events/*.ts` — Discord event listeners. Export `name` (an `Events.*` value), `execute`, optional `once`.
- `src/handlers/message/*.ts` — run on every non-bot message (dispatched by `events/messageCreate.ts`). Export `name` and `execute(message)`.
- `src/functions/` — reusable logic with no discord.js imports (e.g. `meowify`, AoC and Lichess API clients). Tests live next to the file as `*.test.ts`.
- `src/db/` — SQLite via built-in `node:sqlite`. `index.ts` opens the file (`DATABASE_PATH`, default gitignored `data/juno.db`) and runs migrations (`PRAGMA user_version`; never edit a shipped migration, append a new one). `profiles.ts` holds the `linked_accounts` queries. DB functions take `db = getDb()` as their last parameter so tests can pass `openDatabase(':memory:')`. Store Discord IDs as TEXT; always use `?` placeholders.
- `src/scripts/` — dev tools run via npm scripts.
- `src/utils/` — helpers. `filesystem.ts` exports `__dirname`, which points at **`src/`** (not the caller's directory) — build asset paths as `join(__dirname, 'assets', ...)`.
- `src/assets/` — sticker PNGs and meowidi WAV samples.
- `src/typings/discord-client.d.ts` — augments discord.js types (`Command`, `MessageHandler`, `Event`, `client.commands`).

## Conventions

- ESM with explicit `.ts` extensions in relative imports (`import { x } from '../utils/users.ts'`).
- Very strict tsconfig (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`) — use `process.env['X']`, and handle `undefined` from array indexing.
- Use named exports at the bottom: `export { data, execute };`
- Prettier: single quotes, see `.prettierrc.json`.
- Long-running commands (image/audio processing) call `interaction.deferReply()` then `editReply()`.
- Discord IDs (channels, categories, roles, emoji) are hardcoded constants in the files that use them; the bot only runs in one server. Use `.env` only for secrets and values that differ between local testing and the host (e.g. `AOC_*`).
- Bot personality: lowercase, cat-themed replies ("meow", ":3").

## Workflow

- Feature branches + PRs to `main` on GitHub (see DEVELOPMENT.md). Code changes always go through a PR; docs-only changes (README, ROADMAP, CLAUDE.md) may be pushed directly to `main`.
- Planned features, design decisions, and the small-fixes backlog live in `ROADMAP.md`. Read it before starting a feature and update it when plans change or a feature ships.
- `docs/LEARNING.md` is a study guide of concepts learned while building (Shirley is learning). When a feature teaches something new, add it there, organized by topic.
- `docs/ARCHITECTURE.md` explains the architecture with Mermaid diagrams for humans. Update it when the structure changes (new folder, new external service, new table, new flow).
- `.env` holds `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `AOC_SESSION`, `AOC_LEADERBOARD_ID`, `AOC_JOIN_CODE`, and optional `DATABASE_PATH` (absolute and outside the repo on the VM) — never commit it or `data/`.
