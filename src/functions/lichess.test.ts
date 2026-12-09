// Tests for src/functions/lichess.ts. Run with: npm test
// These never call the real Lichess API (fake users, fake fetch), so tests are fast
// and still pass when Lichess is down.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  type LichessUser,
  bioContainsCode,
  fetchLichessUser,
  generateVerificationCode,
} from './lichess.ts';

/** A fake Lichess user with the given profile (or none). */
function fakeUser(profile?: LichessUser['profile']): LichessUser {
  const user: LichessUser = {
    id: 'juno',
    username: 'Juno',
    url: 'https://lichess.org/@/Juno',
    perfs: {},
  };
  if (profile) {
    user.profile = profile;
  }
  return user;
}

test('finds the code anywhere in the bio', () => {
  assert.equal(bioContainsCode(fakeUser({ bio: 'meow juno-7ff35f :3' }), 'juno-7ff35f'), true);
});

test('a bio without the code does not match', () => {
  assert.equal(
    bioContainsCode(fakeUser({ bio: 'just a cat who plays chess' }), 'juno-7ff35f'),
    false
  );
});

test('no profile, no bio, or an empty bio does not match (and does not crash)', () => {
  assert.equal(bioContainsCode(fakeUser(), 'juno-7ff35f'), false);
  assert.equal(bioContainsCode(fakeUser({}), 'juno-7ff35f'), false);
  assert.equal(bioContainsCode(fakeUser({ bio: '' }), 'juno-7ff35f'), false);
});

test('verification codes look like juno-xxxxxx and are different each time', () => {
  const a = generateVerificationCode();
  const b = generateVerificationCode();

  assert.match(a, /^juno-[0-9a-f]{6}$/);
  assert.notEqual(a, b);
});

// fetchLichessUser tests replace the real fetch with a fake that returns a canned
// response, then put the real one back afterwards.
function fakeFetch(t: { after: (fn: () => void) => void }, status: number, body: unknown) {
  const fetchMock = mock.method(globalThis, 'fetch', async () => Response.json(body, { status }));
  t.after(() => fetchMock.mock.restore());
  return fetchMock;
}

test('fetchLichessUser returns the user on success', async (t) => {
  fakeFetch(t, 200, { id: 'juno', username: 'Juno', url: 'u', perfs: {} });

  const user = await fetchLichessUser('Juno');

  assert.equal(user?.username, 'Juno');
});

test('fetchLichessUser returns null for a user that does not exist', async (t) => {
  fakeFetch(t, 404, { error: 'Not found' });

  assert.equal(await fetchLichessUser('nobody'), null);
});

test('fetchLichessUser returns null for a closed account', async (t) => {
  fakeFetch(t, 200, { id: 'gone', username: 'Gone', disabled: true });

  assert.equal(await fetchLichessUser('gone'), null);
});

test('fetchLichessUser throws when Lichess has a problem', async (t) => {
  fakeFetch(t, 500, { error: 'oops' });

  await assert.rejects(fetchLichessUser('juno'));
});

test('fetchLichessUser escapes the username in the URL', async (t) => {
  const fetchMock = fakeFetch(t, 404, {});

  await fetchLichessUser('a/b?x');

  assert.equal(fetchMock.mock.calls[0]?.arguments[0], 'https://lichess.org/api/user/a%2Fb%3Fx');
});
