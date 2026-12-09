// Links between Discord users and their accounts on other services.
// The rest of the bot calls these functions instead of writing SQL itself.
import { getDb } from './index.ts';

type Service = 'lichess';

const SQLITE_CONSTRAINT_UNIQUE = 2067;

/** Thrown when an external account is already linked to a different Discord user. */
class AlreadyLinkedError extends Error {
  constructor(service: Service, externalId: string) {
    super(`${service} account "${externalId}" is already linked to another Discord user`);
  }
}

// Every function takes the database as its last parameter. The bot leaves it out
// and gets the real database; tests pass an in-memory one instead.

/** The external account a Discord user linked for a service, if any. */
function getLink(discordId: string, service: Service, db = getDb()): string | undefined {
  const row = db
    .prepare('SELECT external_id FROM linked_accounts WHERE discord_id = ? AND service = ?')
    .get(discordId, service) as { external_id: string } | undefined;
  return row?.external_id;
}

/** The Discord user who linked an external account, if anyone. */
function findDiscordUser(service: Service, externalId: string, db = getDb()): string | undefined {
  const row = db
    .prepare('SELECT discord_id FROM linked_accounts WHERE service = ? AND external_id = ?')
    .get(service, externalId) as { discord_id: string } | undefined;
  return row?.discord_id;
}

/**
 * Links a Discord user to an external account, replacing their previous link for
 * that service. Throws AlreadyLinkedError if someone else owns the account.
 */
function setLink(discordId: string, service: Service, externalId: string, db = getDb()): void {
  try {
    db.prepare(
      `INSERT INTO linked_accounts (discord_id, service, external_id)
       VALUES (?, ?, ?)
       ON CONFLICT (discord_id, service)
       DO UPDATE SET external_id = excluded.external_id, linked_at = datetime('now')`
    ).run(discordId, service, externalId);
  } catch (error) {
    if ((error as { errcode?: number }).errcode === SQLITE_CONSTRAINT_UNIQUE) {
      throw new AlreadyLinkedError(service, externalId);
    }
    throw error;
  }
}

function removeLink(discordId: string, service: Service, db = getDb()): boolean {
  const result = db
    .prepare('DELETE FROM linked_accounts WHERE discord_id = ? AND service = ?')
    .run(discordId, service);
  return result.changes > 0;
}

export { type Service, AlreadyLinkedError, getLink, findDiscordUser, setLink, removeLink };
