import type { GameDifficulty, View } from './types';

export type GameKey = Exclude<View, 'menu' | 'settings' | 'stats'>;

export const GAME_KEYS: readonly GameKey[] = [
  'tic',
  'memory',
  'reaction',
  'connect',
  'dots',
  'othello',
  'nim',
  'tug',
  'colorwar',
  'quoridor',
] as const;

export interface GameStats {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
  botStreak?: number;
  botBestStreak?: number;
  winsByDifficulty: Record<GameDifficulty, number>;
  bestReactionMs?: number;
}

export type AllStats = Record<GameKey, GameStats>;

type StoredStats = Partial<AllStats> & { reversi?: GameStats };

const STATS_STORAGE_KEY = 'side-quest-stats';

let onStatsRecorded: ((stats: AllStats, prevStats: AllStats) => void) | null = null;

export function setOnStatsRecorded(handler: ((stats: AllStats, prevStats: AllStats) => void) | null): void {
  onStatsRecorded = handler;
}

function createDefaultGameStats(): GameStats {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    streak: 0,
    bestStreak: 0,
    botStreak: 0,
    botBestStreak: 0,
    winsByDifficulty: { easy: 0, normal: 0, hard: 0 },
  };
}

export function createDefaultAllStats(): AllStats {
  return {
    tic: createDefaultGameStats(),
    memory: createDefaultGameStats(),
    reaction: createDefaultGameStats(),
    connect: createDefaultGameStats(),
    dots: createDefaultGameStats(),
    othello: createDefaultGameStats(),
    nim: createDefaultGameStats(),
    tug: createDefaultGameStats(),
    colorwar: createDefaultGameStats(),
    quoridor: createDefaultGameStats(),
  };
}

export function normalizeAllStats(raw: unknown): AllStats {
  const parsed = raw && typeof raw === 'object' ? (raw as StoredStats) : {};
  const result = createDefaultAllStats();
  for (const key of GAME_KEYS) {
    const item = parsed[key] ?? (key === 'othello' ? parsed.reversi : undefined);
    if (item && typeof item === 'object') {
      const botWinsTotal =
        (Number(item.winsByDifficulty?.easy) || 0) +
        (Number(item.winsByDifficulty?.normal) || 0) +
        (Number(item.winsByDifficulty?.hard) || 0);
      const rawBotStreak = Number(item.botStreak) || 0;
      const rawBotBest = Number(item.botBestStreak) || 0;
      result[key] = {
        played: Number(item.played) || 0,
        wins: Number(item.wins) || 0,
        losses: Number(item.losses) || 0,
        draws: Number(item.draws) || 0,
        streak: Number(item.streak) || 0,
        bestStreak: Number(item.bestStreak) || 0,
        botStreak: rawBotStreak,
        botBestStreak: rawBotBest > 0 ? rawBotBest : botWinsTotal > 0 ? 1 : 0,
        winsByDifficulty: {
          easy: Number(item.winsByDifficulty?.easy) || 0,
          normal: Number(item.winsByDifficulty?.normal) || 0,
          hard: Number(item.winsByDifficulty?.hard) || 0,
        },
        bestReactionMs: typeof item.bestReactionMs === 'number' && item.bestReactionMs > 0 ? item.bestReactionMs : undefined,
      };
    }
  }
  return result;
}

export function mergeStats(local: AllStats, remote: AllStats): AllStats {
  const merged = createDefaultAllStats();
  for (const key of GAME_KEYS) {
    const a = local[key] ?? createDefaultGameStats();
    const b = remote[key] ?? createDefaultGameStats();
    const pickCurrent = a.played >= b.played ? a : b;
    const bestReaction =
      a.bestReactionMs && b.bestReactionMs ? Math.min(a.bestReactionMs, b.bestReactionMs) : (a.bestReactionMs ?? b.bestReactionMs);

    merged[key] = {
      played: Math.max(a.played, b.played),
      wins: Math.max(a.wins, b.wins),
      losses: Math.max(a.losses, b.losses),
      draws: Math.max(a.draws, b.draws),
      streak: pickCurrent.streak,
      bestStreak: Math.max(a.bestStreak, b.bestStreak),
      botStreak: pickCurrent.botStreak ?? 0,
      botBestStreak: Math.max(a.botBestStreak ?? 0, b.botBestStreak ?? 0),
      winsByDifficulty: {
        easy: Math.max(a.winsByDifficulty.easy, b.winsByDifficulty.easy),
        normal: Math.max(a.winsByDifficulty.normal, b.winsByDifficulty.normal),
        hard: Math.max(a.winsByDifficulty.hard, b.winsByDifficulty.hard),
      },
      bestReactionMs: bestReaction && bestReaction > 0 ? bestReaction : undefined,
    };
  }
  return merged;
}

export function loadStats(): AllStats {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return createDefaultAllStats();
    return normalizeAllStats(JSON.parse(raw));
  } catch {
    return createDefaultAllStats();
  }
}

export function saveStats(stats: AllStats): void {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Stats remain in memory if storage is disabled
  }
}

export function recordMatchResult(
  game: GameKey,
  outcome: 'win' | 'loss' | 'draw',
  extras?: { reactionMs?: number; difficulty?: GameDifficulty },
): AllStats {
  const all = loadStats();
  const prev = { ...all };
  const current = all[game] ?? createDefaultGameStats();
  const isBotMatch = Boolean(extras?.difficulty);

  const nextStreak = outcome === 'win' ? current.streak + 1 : 0;
  const nextBestStreak = Math.max(current.bestStreak, nextStreak);
  const nextBotStreak = isBotMatch ? (outcome === 'win' ? (current.botStreak ?? 0) + 1 : 0) : (current.botStreak ?? 0);
  const nextBotBestStreak = Math.max(current.botBestStreak ?? 0, nextBotStreak);

  let nextBestReaction = current.bestReactionMs;
  if (extras?.reactionMs && extras.reactionMs > 0) {
    nextBestReaction = nextBestReaction ? Math.min(nextBestReaction, extras.reactionMs) : extras.reactionMs;
  }

  all[game] = {
    played: current.played + 1,
    wins: current.wins + (outcome === 'win' ? 1 : 0),
    losses: current.losses + (outcome === 'loss' ? 1 : 0),
    draws: current.draws + (outcome === 'draw' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    botStreak: nextBotStreak,
    botBestStreak: nextBotBestStreak,
    winsByDifficulty: {
      ...current.winsByDifficulty,
      ...(outcome === 'win' && extras?.difficulty ? { [extras.difficulty]: current.winsByDifficulty[extras.difficulty] + 1 } : {}),
    },
    bestReactionMs: nextBestReaction,
  };

  saveStats(all);
  onStatsRecorded?.(all, prev);
  return all;
}

export function resetAllStats(): AllStats {
  const defaults = createDefaultAllStats();
  saveStats(defaults);
  return defaults;
}
