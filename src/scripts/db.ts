// Dev tool: run one SQL statement against a SQLite database and print the result.
//
//   npm run db -- "SELECT * FROM linked_accounts"
//   npm run db -- --file data/playground.db "CREATE TABLE ..."
//
// Without --file it uses the bot's database (DATABASE_PATH, or data/juno.db).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { config } from 'dotenv';

import { defaultDatabasePath, openDatabase } from '../db/index.ts';

config({ quiet: true });

const { values, positionals } = parseArgs({
  options: { file: { type: 'string' } },
  allowPositionals: true,
});

const sql = positionals[0];
if (!sql) {
  console.error('usage: npm run db -- [--file <path>] "<SQL statement>"');
  process.exit(1);
}

function openForScript(file: string | undefined): DatabaseSync {
  if (file === undefined) {
    // The bot's database: run migrations too, so its tables exist even before
    // the bot has used it (e.g. a fresh clone, or the VM right after deploying).
    return openDatabase(defaultDatabasePath());
  }
  // Any other file (e.g. a playground): open as-is. Opening a SQLite file that
  // doesn't exist creates it, so the folder must exist.
  mkdirSync(dirname(file), { recursive: true });
  return new DatabaseSync(file);
}

const db = openForScript(values.file);

try {
  const statement = db.prepare(sql);

  // Statements that return rows (SELECT, PRAGMA, ... RETURNING) have result columns
  // and are read with .all(); everything else (CREATE, INSERT, UPDATE, DELETE) is
  // executed with .run().
  if (statement.columns().length > 0) {
    const rows = statement.all();
    if (rows.length === 0) {
      console.log('(no rows)');
    } else {
      console.table(rows);
    }
  } else {
    const result = statement.run();
    console.log(`ok, ${result.changes} row(s) changed`);
  }
} catch (error) {
  console.error('SQL error:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  db.close();
}
