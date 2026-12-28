import assert from 'node:assert';
import {
  base64UrlEncode,
  computeAchievementProgress,
  computeLeaderboardScores,
  getNewlyUnlockedAchievements,
  resolvePortalUrl,
  shouldSubmitLeaderboardScore,
} from './portal.ts';
import { createDefaultAllStats, mergeStats, type AllStats } from './stats.ts';

function emptyStats(): AllStats {
  return createDefaultAllStats();
}

const zero = computeAchievementProgress(emptyStats());
assert.strictEqual(
  zero.every((a) => a.progress === 0 && !a.unlocked),
  true,
  'Fresh stats should have 0% on all achievements',
);
assert.deepStrictEqual(computeLeaderboardScores(emptyStats()), [], 'Fresh stats should emit no leaderboard scores');

const active = emptyStats();
active.tic.played = 3;
active.tic.wins = 3;
active.tic.bestStreak = 3;
active.tic.botBestStreak = 2;
active.tic.winsByDifficulty.hard = 1;
active.reaction.played = 1;
active.reaction.bestReactionMs = 220;

const progress = Object.fromEntries(computeAchievementProgress(active).map((a) => [a.code, a]));
assert.strictEqual(progress.first_win.unlocked, true, 'first_win should unlock on 1+ win');
assert.strictEqual(progress.win_10.progress, 30, 'win_10 should be 30% at 3 wins');
assert.strictEqual(progress.streak_3.unlocked, true, 'streak_3 should unlock at bestStreak 3');
assert.strictEqual(progress.streak_5.progress, 60, 'streak_5 should be 60% at bestStreak 3');
assert.strictEqual(progress.hard_win.unlocked, true, 'hard_win should unlock on hard bot win');
assert.strictEqual(progress.reaction_fast.unlocked, true, 'reaction_fast should unlock under 250ms');

// Leaderboard scores must come strictly from bot stats
const twoPlayerOnly = emptyStats();
twoPlayerOnly.tic.played = 5;
twoPlayerOnly.tic.wins = 5;
twoPlayerOnly.tic.bestStreak = 5;
assert.deepStrictEqual(computeLeaderboardScores(twoPlayerOnly), [], '2-player-only wins must not produce leaderboard scores');

const lbScores = Object.fromEntries(computeLeaderboardScores(active).map((s) => [s.code, s.score]));
assert.deepStrictEqual(lbScores, {
  total_wins: 1,
  hard_wins: 1,
  best_streak: 2,
  reaction_best_ms: 220,
});

assert.strictEqual(shouldSubmitLeaderboardScore(undefined, 1, 'desc'), true);
assert.strictEqual(shouldSubmitLeaderboardScore(5, 5, 'desc'), false);
assert.strictEqual(shouldSubmitLeaderboardScore(5, 6, 'desc'), true);
assert.strictEqual(shouldSubmitLeaderboardScore(5, 4, 'desc'), false);
assert.strictEqual(shouldSubmitLeaderboardScore(250, 220, 'asc'), true);
assert.strictEqual(shouldSubmitLeaderboardScore(250, 280, 'asc'), false);
assert.strictEqual(shouldSubmitLeaderboardScore(undefined, 0, 'asc'), false);

// Merge stats keeps monotonic highs and lowest valid reaction time
const local = emptyStats();
local.tic.played = 4;
local.tic.wins = 2;
local.tic.bestStreak = 2;
local.tic.winsByDifficulty.easy = 2;
local.tic.botBestStreak = 2;
local.reaction.bestReactionMs = 260;

const remote = emptyStats();
remote.tic.played = 6;
remote.tic.wins = 3;
remote.tic.streak = 1;
remote.tic.bestStreak = 3;
remote.tic.winsByDifficulty.hard = 1;
remote.tic.botBestStreak = 1;
remote.reaction.bestReactionMs = 215;

const merged = mergeStats(local, remote);
assert.strictEqual(merged.tic.played, 6);
assert.strictEqual(merged.tic.wins, 3);
assert.strictEqual(merged.tic.streak, 1, 'streak comes from side with more played matches');
assert.strictEqual(merged.tic.winsByDifficulty.easy, 2);
assert.strictEqual(merged.tic.winsByDifficulty.hard, 1);
assert.strictEqual(merged.tic.botBestStreak, 2);
assert.strictEqual(merged.reaction.bestReactionMs, 215);

// Resolve relative Portal avatar/media URLs
assert.strictEqual(resolvePortalUrl('/media/abc'), 'https://portal.app.mcheraghi.ir/media/abc');
assert.strictEqual(resolvePortalUrl('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
assert.strictEqual(resolvePortalUrl(''), undefined);

// Newly unlocked achievement transition detection
const newlyUnlocked = getNewlyUnlockedAchievements(emptyStats(), active).map((a) => a.code);
assert.deepStrictEqual(newlyUnlocked, ['first_win', 'streak_3', 'hard_win', 'reaction_fast']);
assert.deepStrictEqual(getNewlyUnlockedAchievements(active, active), [], 'Already unlocked achievements must not re-fire');
assert.deepStrictEqual(
  getNewlyUnlockedAchievements(emptyStats(), active, new Set(['first_win', 'hard_win'])).map((a) => a.code),
  ['streak_3', 'reaction_fast'],
  'Previously synced remote achievements must not re-fire',
);

assert.strictEqual(
  base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xbf])),
  '-_-_',
  'base64UrlEncode should use URL-safe chars without padding',
);
