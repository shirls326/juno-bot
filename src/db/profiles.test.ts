// Tests for src/db/profiles.ts. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { openDatabase } from './index.ts';
import { AlreadyLinkedError, getLink, findDiscordUser, setLink, removeLink } from './profiles.ts';

// Each test gets its own brand-new in-memory database, so tests can't affect
// each other and never touch the real data/juno.db.

test('a linked account can be looked up both ways', () => {
  const db = openDatabase(':memory:');

  setLink('111', 'lichess', 'shirls326', db);

  assert.equal(getLink('111', 'lichess', db), 'shirls326');
  assert.equal(findDiscordUser('lichess', 'shirls326', db), '111');
});

test('a user with no link gets undefined', () => {
  const db = openDatabase(':memory:');

  assert.equal(getLink('999', 'lichess', db), undefined);
});

test('relinking replaces the old account', () => {
  const db = openDatabase(':memory:');

  setLink('111', 'lichess', 'oldname', db);
  setLink('111', 'lichess', 'newname', db);

  assert.equal(getLink('111', 'lichess', db), 'newname');
  // The old account is free again for someone else.
  assert.equal(findDiscordUser('lichess', 'oldname', db), undefined);
});

test("claiming someone else's account throws AlreadyLinkedError", () => {
  const db = openDatabase(':memory:');
  setLink('111', 'lichess', 'shirls326', db);

  assert.throws(() => setLink('222', 'lichess', 'shirls326', db), AlreadyLinkedError);
  // The original owner keeps the link.
  assert.equal(findDiscordUser('lichess', 'shirls326', db), '111');
});

test('unlinking removes the link, and returns false the second time', () => {
  const db = openDatabase(':memory:');
  setLink('111', 'lichess', 'shirls326', db);

  assert.equal(removeLink('111', 'lichess', db), true);

  assert.equal(getLink('111', 'lichess', db), undefined);
  assert.equal(findDiscordUser('lichess', 'shirls326', db), undefined);

  // Nothing left to remove now.
  assert.equal(removeLink('111', 'lichess', db), false);
});
