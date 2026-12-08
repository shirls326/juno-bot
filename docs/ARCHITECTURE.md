# Juno Bot Architecture

How the bot is put together, with diagrams. GitHub draws the diagrams automatically (they're written in [Mermaid](https://mermaid.js.org/)); in VS Code, install the "Markdown Preview Mermaid Support" extension and open the preview (Ctrl+Shift+V).

For setup and the contribution process see [DEVELOPMENT.md](../DEVELOPMENT.md). For plans see [ROADMAP.md](../ROADMAP.md). For concepts explained from scratch see [LEARNING.md](LEARNING.md).

## 1. The big picture

```mermaid
flowchart LR
    users["👥 Server members"] <--> discord["Discord"]
    discord <-->|"events in,<br/>replies out"| bot

    subgraph vm ["Google Cloud VM (systemd: juno.service)"]
        bot["Juno Bot<br/>Node 24 + discord.js"]
        db[("SQLite file<br/>juno.db")]
        bot <--> db
    end

    bot -->|"leaderboard JSON<br/>(session cookie)"| aoc["Advent of Code"]
    bot -->|"user profiles,<br/>ratings"| lichess["Lichess API"]
```

- The bot keeps one long-lived connection to Discord. Discord pushes **events** to it (someone used a slash command, sent a message, ...), and the bot calls Discord's API to reply.
- **Advent of Code** and **Lichess** are only called when a command needs them.
- The **database** is a single file on the VM's disk (path from `DATABASE_PATH`). It only stores links between Discord users and external accounts; everything else (ratings, stars) is fetched live.

## 2. Folder map

```mermaid
flowchart TD
    index["src/index.ts<br/>startup: loads everything below"]

    subgraph discordSide ["Talks to Discord"]
        events["src/events/<br/>ready, interactionCreate, messageCreate"]
        commands["src/commands/&lt;category&gt;/<br/>one file per slash command"]
        handlers["src/handlers/message/<br/>greet, meowify, react"]
    end

    subgraph logic ["Logic (no Discord code, easy to test)"]
        functions["src/functions/<br/>aoc, lichess, meowify, get_sticker"]
        dbmod["src/db/<br/>index: open + migrate<br/>profiles: link queries"]
    end

    utils["src/utils/<br/>filesystem, users"]
    assets["src/assets/<br/>stickers, meowidi samples"]

    index --> events
    index --> commands
    index --> handlers
    events -->|"slash command"| commands
    events -->|"every message"| handlers
    commands --> functions
    commands --> dbmod
    handlers --> functions
    commands --> assets
    commands -.-> utils
    functions -.-> utils
```

The key rule: **`commands/` and `handlers/` are the "mouth"** (read Discord input, send replies), and **`functions/` and `db/` are the "brain"** (do the actual work). The brain never imports discord.js, which is why it can be unit tested with `npm test`.

| Folder                  | What goes there                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `src/commands/<cat>/`   | Slash commands. Export `data` (name, options) and `execute(interaction)`.                  |
| `src/events/`           | Discord event listeners. Export `name`, `execute`, optional `once`.                        |
| `src/handlers/message/` | Run on every non-bot message. Export `name` and `execute(message)`.                        |
| `src/functions/`        | Reusable logic and API clients (AoC, Lichess).                                             |
| `src/db/`               | SQLite: `index.ts` opens the file and runs migrations, `profiles.ts` has the link queries. |
| `src/scripts/`          | Dev tools run with npm (`npm run db`).                                                     |
| `src/utils/`            | Small helpers. `__dirname` from `filesystem.ts` points at `src/`.                          |
| `*.test.ts`             | Tests, next to the file they test. Run with `npm test`.                                    |

## 3. Startup: auto-discovery

There's no list of commands to keep up to date. On startup, `src/index.ts` reads the folders and loads whatever files it finds:

```mermaid
flowchart TD
    start(["npm start"]) --> env["Load .env"]
    env --> cmds["For each file in src/commands/*/<br/>(skip files starting with _)"]
    cmds --> cmap["client.commands<br/>name → command"]
    env --> evs["For each file in src/events/"]
    evs --> listen["client.on(event name, execute)"]
    env --> hs["For each file in src/handlers/message/"]
    hs --> hmap["client.messageHandlers"]
    cmap & listen & hmap --> login["client.login(DISCORD_BOT_TOKEN)"]
    login --> ready(["ready event: Juno is online"])
```

Adding a command = adding a file, then running `npm run deploy-commands` so Discord shows it in the `/` menu.

The database is **not** opened at startup: `getDb()` opens it (and runs any missing migrations) the first time a command needs it.

## 4. What happens when someone uses a slash command

Example: `/aoc leaderboard`.

```mermaid
sequenceDiagram
    actor U as User
    participant D as Discord
    participant E as events/interactionCreate.ts
    participant C as commands/fun/aoc.ts
    participant F as functions/aoc.ts
    participant A as adventofcode.com

    U->>D: /aoc leaderboard
    D->>E: interaction
    E->>C: execute(interaction)
    C->>D: deferReply() "Juno is thinking…"
    Note over C,D: must happen within 3 seconds
    C->>F: getLeaderboard()
    alt cached less than 15 min ago
        F-->>C: cached data
    else
        F->>A: GET leaderboard JSON
        A-->>F: members, stars
        F-->>C: fresh data
    end
    C->>D: editReply(embed)
    D->>U: leaderboard embed
```

If `execute` throws, `interactionCreate.ts` catches it and replies "There was an error while executing this command!" so the user isn't left waiting.

## 5. What happens when someone sends a message

```mermaid
flowchart LR
    msg["New message"] --> mc["events/messageCreate.ts"]
    mc -->|"from a bot?"| ignore["ignore"]
    mc -->|"from a person"| all["run every handler"]
    all --> greet["greet.ts"]
    all --> meow["meowify.ts"]
    all --> react["react.ts"]
```

Each handler decides for itself whether the message is relevant, and an error in one handler doesn't stop the others.

## 6. Profiles: linking a Lichess account

`/profile link lichess <username>` proves ownership: only the real owner can edit an account's Lichess bio.

```mermaid
sequenceDiagram
    actor U as User
    participant P as commands/utility/profile.ts
    participant L as Lichess API
    participant DB as db/profiles.ts

    U->>P: /profile link lichess shirls326
    P->>L: fetchLichessUser
    alt no such user
        P-->>U: "no lichess user called …"
    else
        P->>DB: findDiscordUser: already taken?
        P-->>U: code juno-7ff35f + [verify] button (only you see it)
        Note over P: collector listens for clicks for 10 minutes
        U->>L: pastes the code into their bio
        U->>P: clicks verify
        P->>L: fetchLichessUser again
        alt code not in bio yet
            P-->>U: "i don't see the code yet" (button stays)
        else code found
            P->>DB: setLink(discord id, lichess, id)
            P-->>U: "linked ✅"
        end
    end
    Note over P,U: if 10 minutes pass first: "expired", button removed
```

`/profile view` reads the link from the database and fetches **live** ratings from Lichess. `/profile unlink` deletes the row.

## 7. The database

```mermaid
erDiagram
    linked_accounts {
        TEXT discord_id PK "Discord user ID (snowflake, as text)"
        TEXT service PK "'lichess' (later 'aoc')"
        TEXT external_id UK "account on that service, e.g. Lichess id"
        TEXT linked_at "UTC timestamp, set on link and relink"
    }
```

- **Primary key `(discord_id, service)`:** one link per service per person. Relinking replaces it.
- **Unique `(service, external_id)`:** one Discord owner per external account.
- **Migrations** in `src/db/index.ts` create and upgrade the tables automatically. The file remembers its version in `PRAGMA user_version`, so only missing steps run. Never edit a shipped migration; add a new one.
- Inspect it with `npm run db -- "SELECT * FROM linked_accounts"`.

## 8. From laptop to production

```mermaid
flowchart LR
    subgraph pc ["Your PC"]
        code["feature branch"] --> checks["npm run build<br/>npm test"]
        checks --> testbot["npm start<br/>with the TEST bot's .env"]
    end
    testbot -->|"works"| pr["Pull request<br/>on GitHub"]
    pr -->|"review + merge"| main["main branch"]
    main --> vm

    subgraph vm ["Google Cloud VM"]
        pull["git pull"] --> deps["npm install<br/>(if packages changed)"]
        deps --> deploy["npm run deploy-commands<br/>(if commands changed)"]
        deploy --> restart["sudo systemctl restart juno.service"]
    end
```

Each machine has its own `.env` (test bot token locally, real bot token on the VM) and its own database file, which is why neither is committed to git.
