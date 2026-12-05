import assert from 'node:assert';
import { base64UrlEncode, computeAchievementProgress } from './portal.ts';
import type { AllStats, GameKey } from './stats.ts';

function emptyStats(): AllStats {
  const keys: GameKey[] = ['tic', 'memory', 'reaction', 'connect', 'dots', 'othello', 'nim', 'tug', 'colorwar', 'quoridor', 'laser'];
  const out = {} as AllStats;
  for (const key of keys) {
    out[key] = {
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      streak: 0,
      bestStreak: 0,
      winsByDifficulty: { easy: 0, normal: 0, hard: 0 },
    };
  }
  return out;
}

const zero = computeAchievementProgress(emptyStats());
assert.strictEqual(
  zero.every((a) => a.progress === 0 && !a.unlocked),
  true,
  'Fresh stats should have 0% on all achievements',
);

const active = emptyStats();
active.tic.played = 3;
active.tic.wins = 3;
active.tic.bestStreak = 3;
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

assert.strictEqual(
  base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xbf])),
  '-_-_',
  'base64UrlEncode should use URL-safe chars without padding',
);
