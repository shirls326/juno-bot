// Opens the bot's SQLite database and keeps its tables up to date.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { __dirname } from '../utils/filesystem.ts';

// Each entry upgrades the database by one version. The database remembers its
// version (PRAGMA user_version), so on startup only the missing steps run.
// Never edit a migration that has shipped; add a new one to the end instead.
const MIGRATIONS: string[] = [
  // Version 1: Discord user <-> external account links (Lichess, AoC, ...)
  `CREATE TABLE linked_accounts (
    discord_id  TEXT NOT NULL,
    service     TEXT NOT NULL,
    external_id TEXT NOT NULL,
    linked_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (discord_id, service),
    UNIQUE (service, external_id)
  )`,
];

/** DATABASE_PATH from .env, or data/juno.db in the repo for local development. */
function defaultDatabasePath(): string {
  // || (not ??) so an empty "DATABASE_PATH=" line also falls back to the default.
  return process.env['DATABASE_PATH'] || join(__dirname, '..', 'data', 'juno.db');
}

function migrate(db: DatabaseSync): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };

  for (let version = current; version < MIGRATIONS.length; version++) {
    // A transaction makes the step all-or-nothing: if the SQL fails halfway,
    // ROLLBACK undoes it so the database is never left half-upgraded.
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    console.log(`[db] migrated to version ${version + 1}`);
  }
}

/** Opens (creating if needed) a database file and brings it up to date. ':memory:' is for tests. */
function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  migrate(db);
  return db;
}

let db: DatabaseSync | null = null;

/** The bot's shared database connection, opened on first use. */
function getDb(): DatabaseSync {
  db ??= openDatabase(defaultDatabasePath());
  return db;
}

export { defaultDatabasePath, openDatabase, getDb };
