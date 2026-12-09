// Talks to the Lichess API. Used by /profile now, and by chess challenges later.
import { randomBytes } from 'node:crypto';

const REQUEST_TIMEOUT_MS = 10_000;

type Perf = { rating: number; prov?: boolean };

/** The parts of a Lichess user (GET /api/user/<name>) that the bot uses. */
type LichessUser = {
  id: string; // lowercase username, e.g. "shirls326"
  username: string; // as the user typed it, e.g. "Shirls326"
  url: string;
  disabled?: boolean; // true for closed accounts
  profile?: { bio?: string };
  perfs: {
    bullet?: Perf;
    blitz?: Perf;
    rapid?: Perf;
    classical?: Perf;
  };
};

/** Looks up a Lichess user. Returns null if no such user exists (or it was closed); throws on other errors. */
async function fetchLichessUser(username: string): Promise<LichessUser | null> {
  const res = await fetch(`https://lichess.org/api/user/${encodeURIComponent(username)}`, {
    headers: { 'User-Agent': 'github.com/shirls326/juno-bot' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Lichess request failed: ${res.status} ${res.statusText}`);
  }
  const user = (await res.json()) as LichessUser;
  // A closed account comes back as a stub (no ratings or url) instead of a 404,
  // so treat it the same as a user that doesn't exist.
  if (user.disabled) {
    return null;
  }
  return user;
}

/** A short random code like "juno-7f3a9c" for the user to paste into their Lichess bio. */
function generateVerificationCode(): string {
  return `juno-${randomBytes(3).toString('hex')}`;
}

/** Whether the user pasted the verification code anywhere in their Lichess bio. */
function bioContainsCode(user: LichessUser, code: string): boolean {
  return !!user.profile?.bio && user.profile.bio.includes(code);
}

export { type LichessUser, fetchLichessUser, generateVerificationCode, bioContainsCode };
