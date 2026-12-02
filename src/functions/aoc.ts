// Advent of Code private leaderboard: fetching, caching, ranking, and formatting.
// No Discord code lives here, so this logic can be reused or tested on its own.

const AOC_YEAR = 2026;
const CACHE_TTL_MS = 15 * 60 * 1000; // AoC asks for at most one request per 15 minutes
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ROWS = 20;
const NAME_WIDTH = 12;

// These types mirror the JSON AoC returns. TypeScript can't check data coming
// from the internet, so they describe what we observed in a real response.
interface AocStar {
  get_star_ts: number; // unix seconds
}

interface AocMember {
  id: number;
  name: string | null; // null for anonymous users
  stars: number;
  local_score: number;
  last_star_ts: number;
  completion_day_level: Record<string, Record<string, AocStar>>; // day -> part -> star
}

interface AocLeaderboard {
  event: string;
  num_days: number;
  day1_ts: number; // when day 1 unlocked, unix seconds
  members: Record<string, AocMember>;
}

interface CachedLeaderboard {
  data: AocLeaderboard;
  fetchedAt: number; // unix ms
}

/** Thrown when AoC sends back a login page instead of JSON (expired/invalid cookie). */
class AocSessionError extends Error {}

function isAocConfigured(): boolean {
  return Boolean(process.env['AOC_SESSION'] && process.env['AOC_LEADERBOARD_ID']);
}

async function fetchLeaderboard(): Promise<CachedLeaderboard> {
  const leaderboardId = process.env['AOC_LEADERBOARD_ID'];
  const url = `https://adventofcode.com/${AOC_YEAR}/leaderboard/private/view/${leaderboardId}.json`;

  const res = await fetch(url, {
    headers: {
      Cookie: `session=${process.env['AOC_SESSION']}`,
      'User-Agent': 'github.com/shirls326/juno-bot',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if ([400, 401, 403].includes(res.status)) {
    throw new AocSessionError(`AoC rejected the session (HTTP ${res.status})`);
  }
  if (!res.ok) {
    throw new Error(`AoC returned HTTP ${res.status}`);
  }
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new AocSessionError('AoC did not return JSON; AOC_SESSION is probably expired');
  }

  const data = (await res.json()) as AocLeaderboard;
  // The cookie's owner is always a member, so an empty board means the session is wrong.
  if (Object.keys(data.members ?? {}).length === 0) {
    throw new AocSessionError('AoC returned a leaderboard with no members');
  }

  console.log('[aoc] fetched leaderboard');
  return { data, fetchedAt: Date.now() };
}

let cache: CachedLeaderboard | null = null;
let inFlight: Promise<CachedLeaderboard> | null = null;
let lastFailure: { error: unknown; at: number } | null = null;

/**
 * Returns the leaderboard, contacting AoC at most once per CACHE_TTL_MS, whether
 * the last attempt succeeded or failed. If a fetch is already running, callers
 * share it instead of starting a second one. If a refresh fails for a reason
 * other than a bad session, the last good leaderboard is returned instead.
 */
async function getLeaderboard(): Promise<CachedLeaderboard> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }

  if (lastFailure && Date.now() - lastFailure.at < CACHE_TTL_MS) {
    return staleOrThrow(lastFailure.error);
  }

  if (!inFlight) {
    inFlight = fetchLeaderboard()
      .then((result) => {
        cache = result;
        lastFailure = null;
        return result;
      })
      .catch((error: unknown) => {
        lastFailure = { error, at: Date.now() };
        return staleOrThrow(error);
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

// A bad session should be surfaced so someone refreshes it; other failures
// (timeouts, AoC outages) fall back to the last good data, whose age the footer shows.
function staleOrThrow(error: unknown): CachedLeaderboard {
  if (cache && !(error instanceof AocSessionError)) {
    return cache;
  }
  throw error;
}

/** Number of puzzles unlocked so far (0 before the event, num_days after it). */
function unlockedDays(data: AocLeaderboard, now = Date.now()): number {
  const daysSinceStart = Math.floor((now / 1000 - data.day1_ts) / 86_400) + 1;
  return Math.max(0, Math.min(data.num_days, daysSinceStart));
}

/** Most stars first; on a tie, whoever reached that star count earliest. */
function rankMembers(data: AocLeaderboard): AocMember[] {
  return Object.values(data.members)
    .filter((member) => member.stars > 0)
    .sort((a, b) => b.stars - a.stars || a.last_star_ts - b.last_star_ts);
}

function displayName(member: AocMember): string {
  // Strip backticks so a name can't break out of the code block.
  // Array.from splits by character, not UTF-16 unit, so emoji aren't cut in half.
  const chars = Array.from((member.name ?? `anonymous #${member.id}`).replaceAll('`', ''));
  return chars.length > NAME_WIDTH ? chars.slice(0, NAME_WIDTH - 1).join('') + '…' : chars.join('');
}

function dayCell(member: AocMember, day: number): string {
  const parts = member.completion_day_level[String(day)];
  if (parts?.['2']) return '★';
  if (parts?.['1']) return '☆';
  return '·';
}

// One function builds every line, so the header and rows always line up.
function row(rank: string, name: string, stars: string, cells: string): string {
  // padEnd counts UTF-16 units, so pad by character count to keep emoji names aligned.
  const paddedName = name + ' '.repeat(Math.max(0, NAME_WIDTH - Array.from(name).length));
  return `${rank.padStart(3)} ${paddedName} ${stars.padStart(3)}  ${cells}`;
}

/** Renders the leaderboard as a monospace grid inside a Discord code block. */
function formatLeaderboard(data: AocLeaderboard, now = Date.now()): string {
  const ranked = rankMembers(data);
  if (ranked.length === 0) {
    return 'no stars yet... get coding meow';
  }

  const days = Array.from({ length: unlockedDays(data, now) }, (_, i) => i + 1);
  const lines: string[] = [];

  // Two-digit days get a "tens" row above so each column stays one character wide.
  if (days.length >= 10) {
    lines.push(row('', '', '', days.map((d) => (d >= 10 ? '1' : ' ')).join(' ')).trimEnd());
  }
  lines.push(row('#', 'name', '★', days.map((d) => d % 10).join(' ')));

  ranked.slice(0, MAX_ROWS).forEach((member, i) => {
    const cells = days.map((day) => dayCell(member, day)).join(' ');
    lines.push(row(`${i + 1}.`, displayName(member), String(member.stars), cells));
  });

  if (ranked.length > MAX_ROWS) {
    lines.push(`...and ${ranked.length - MAX_ROWS} more`);
  }

  return '```\n' + lines.join('\n') + '\n```\n★ both parts · ☆ part 1 only';
}

export {
  AOC_YEAR,
  CACHE_TTL_MS,
  AocSessionError,
  isAocConfigured,
  getLeaderboard,
  formatLeaderboard,
  type AocLeaderboard,
};
