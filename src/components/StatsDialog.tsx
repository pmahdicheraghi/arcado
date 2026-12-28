import { useEffect, useState, type ReactElement } from 'react';
import { useI18n } from '../app/i18n';
import { ConnectionStatus, Icon, PortalAvatar } from './react-layout';
import { GAME_KEYS, loadStats, resetAllStats, type AllStats, type GameKey } from '../app/stats';
import {
  ACHIEVEMENTS,
  computeAchievementProgress,
  fetchPortalAchievements,
  fetchPortalLeaderboard,
  getPortalDisplayName,
  LEADERBOARD_DEFINITIONS,
  startPortalLogin,
  subscribeStatsUpdated,
  syncAllToPortal,
  type LeaderboardCode,
  type LeaderboardResponse,
  type LeaderboardScoreFormat,
  type PortalSession,
  type PortalStatus,
  type RemoteAchievement,
} from '../app/portal';
import { playTapSound } from '../app/sfx';
import { animateIn } from '../app/animation';
import type { GameDifficulty } from '../app/types';

type StatsTab = 'leaderboard' | 'achievements' | 'stats';
const DIFFICULTIES: readonly GameDifficulty[] = ['easy', 'normal', 'hard'];

function gameTitle(key: GameKey, t: ReturnType<typeof useI18n>['t']): string {
  switch (key) {
    case 'tic':
      return t('ticTacToe');
    case 'memory':
      return t('memoryMatch');
    case 'reaction':
      return t('reactionDuel');
    case 'connect':
      return t('connectFour');
    case 'dots':
      return t('dotsBoxes');
    case 'othello':
      return t('othello');
    case 'nim':
      return t('nim');
    case 'tug':
      return t('tugOfWar');
    case 'colorwar':
      return t('colorwar');
    case 'quoridor':
      return t('quoridor');
  }
}

function gameIcon(key: GameKey): string {
  switch (key) {
    case 'connect':
    case 'dots':
    case 'othello':
    case 'quoridor':
      return 'grid';
    case 'nim':
      return 'flame';
    case 'tug':
      return 'zap';
    default:
      return 'spark';
  }
}

function formatLeaderboardScore(score: number, format: LeaderboardScoreFormat, formatter: Intl.NumberFormat, msUnit: string): string {
  if (format === 'time_ms') {
    return `${formatter.format(score)} ${msUnit}`;
  }
  return formatter.format(score);
}

export function StatsPage({
  portalSession,
  portalStatus,
  onBack,
}: {
  portalSession: PortalSession | null;
  portalStatus: PortalStatus;
  onBack: () => void;
}): ReactElement {
  const { language, t } = useI18n();
  const [tab, setTab] = useState<StatsTab>('leaderboard');
  const [stats, setStats] = useState<AllStats>(() => loadStats());
  const [confirmReset, setConfirmReset] = useState(false);
  const [remoteAchievements, setRemoteAchievements] = useState<RemoteAchievement[]>([]);
  const [selectedBoard, setSelectedBoard] = useState<LeaderboardCode>('total_wins');
  const [boardPage, setBoardPage] = useState(1);
  const [boardData, setBoardData] = useState<LeaderboardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);

  const numberFormatter = new Intl.NumberFormat(language === 'fa' ? 'fa-IR' : 'en');

  useEffect(() => animateIn('.stats-page-intro > *, .stats-tabs, .stats-panel'), [tab]);

  useEffect(() => subscribeStatsUpdated(setStats), []);

  useEffect(() => {
    if (!portalSession) {
      setRemoteAchievements([]);
      return;
    }
    void fetchPortalAchievements().then(({ items, ok }) => {
      if (ok) setRemoteAchievements(items);
    });
  }, [portalSession]);

  useEffect(() => {
    if (tab !== 'leaderboard') return;
    let active = true;
    setBoardLoading(true);
    void fetchPortalLeaderboard(selectedBoard, boardPage).then((res) => {
      if (!active) return;
      setBoardData(res);
      setBoardLoading(false);
    });
    return () => {
      active = false;
    };
  }, [tab, selectedBoard, boardPage, portalSession]);

  const localProgress = computeAchievementProgress(stats);
  const mergedAchievements = ACHIEVEMENTS.map((def) => {
    const local = localProgress.find((p) => p.code === def.code)?.progress ?? 0;
    const remote = remoteAchievements.find((r) => r.code === def.code)?.progress ?? 0;
    const progress = Math.max(local, remote);
    return { ...def, progress, unlocked: progress >= 100 };
  });
  const unlockedCount = mergedAchievements.filter((a) => a.unlocked).length;

  const totalPlayed = GAME_KEYS.reduce((acc, k) => acc + stats[k].played, 0);
  const totalWins = GAME_KEYS.reduce((acc, k) => acc + stats[k].wins, 0);
  const overallWinRate = totalPlayed > 0 ? Math.round((totalWins / totalPlayed) * 100) : 0;
  const bestOverallStreak = Math.max(0, ...GAME_KEYS.map((k) => stats[k].bestStreak));

  const selectedDef = LEADERBOARD_DEFINITIONS.find((d) => d.code === selectedBoard) ?? LEADERBOARD_DEFINITIONS[0];
  const scoreFormat = boardData?.board?.score_format ?? selectedDef.scoreFormat;
  const portalName = getPortalDisplayName(portalSession?.profile);

  const syncMessage = (() => {
    if (!portalSession) return t('portalLocalOnly');
    if (portalStatus.sync === 'needs_reconnect') return t('portalNeedsReconnect');
    if (portalStatus.connection !== 'online') return t('portalSyncOffline');
    if (portalStatus.sync === 'syncing') return t('portalSyncing');
    if (portalStatus.sync === 'error') return t('portalSyncError');
    if (portalStatus.sync === 'synced') return t('portalSynced');
    return t('portalConnectedAs', { name: portalName || portalSession.profile.sub });
  })();

  const handleReset = () => {
    playTapSound();
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    const fresh = resetAllStats();
    setStats(fresh);
    setConfirmReset(false);
  };

  const handleRefresh = () => {
    playTapSound();
    if (portalSession) {
      void syncAllToPortal(stats).then(() => {
        void fetchPortalAchievements().then(({ items, ok }) => {
          if (ok) setRemoteAchievements(items);
        });
      });
    }
    if (tab === 'leaderboard') {
      setBoardLoading(true);
      void fetchPortalLeaderboard(selectedBoard, boardPage).then((res) => {
        setBoardData(res);
        setBoardLoading(false);
      });
    }
  };

  return (
    <main className="shell stats-screen">
      <header className="topbar subpage-topbar">
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            playTapSound();
            onBack();
          }}
          aria-label={t('backToMenu')}
        >
          <Icon name="back" />
        </button>
        <span className="topbar-title">{t('statsTitle')}</span>
        <span className="topbar-spacer" aria-hidden="true" />
        <ConnectionStatus state={portalStatus.connection} />
        <button type="button" className="icon-btn" onClick={handleRefresh} aria-label={t('refresh')}>
          <Icon name="refresh" />
        </button>
      </header>

      <section className="stats-page-intro">
        <div className="eyebrow align-left">
          <Icon name="trophy" /> {t('stats')}
        </div>
        <div className="stats-intro-head">
          <h1>{tab === 'leaderboard' ? t('tabLeaderboard') : tab === 'achievements' ? t('tabAchievements') : t('statsTitle')}</h1>
          {portalSession && <PortalAvatar src={portalSession.profile.avatarUrl} name={portalName || portalSession.profile.sub} size={42} />}
        </div>
        <p>{syncMessage}</p>
        {portalSession && portalStatus.sync === 'needs_reconnect' && (
          <button
            type="button"
            className="settings-portal-btn stats-reconnect-btn"
            onClick={() => {
              playTapSound();
              void startPortalLogin();
            }}
          >
            {t('portalReconnect')}
          </button>
        )}
      </section>

      <div className="stats-tabs" role="tablist" aria-label={t('statsTitle')}>
        {(['leaderboard', 'achievements', 'stats'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`stats-tab-btn ${tab === key ? 'is-active' : ''}`}
            onClick={() => {
              playTapSound();
              setTab(key);
            }}
          >
            {t(key === 'leaderboard' ? 'tabLeaderboard' : key === 'achievements' ? 'tabAchievements' : 'tabStats')}
          </button>
        ))}
      </div>

      <section className="stats-page-content">
        {tab === 'leaderboard' && (
          <div className="stats-panel stats-leaderboard">
            <div className="stats-lb-chips" role="group" aria-label={t('tabLeaderboard')}>
              {LEADERBOARD_DEFINITIONS.map((def) => (
                <button
                  key={def.code}
                  type="button"
                  className={`stats-lb-chip ${selectedBoard === def.code ? 'is-active' : ''}`}
                  onClick={() => {
                    playTapSound();
                    setSelectedBoard(def.code);
                    setBoardPage(1);
                  }}
                >
                  {t(def.titleKey)}
                </button>
              ))}
            </div>

            <p className="stats-lb-note">
              {t(selectedDef.descKey)} · {t('leaderboardBotOnlyNote')}
            </p>

            {boardData?.me && (
              <div className="stats-lb-me-card">
                <span className="stats-lb-rank is-me">#{numberFormatter.format(boardData.me.rank)}</span>
                <PortalAvatar src={boardData.me.avatar_url} name={boardData.me.display_name} size={32} />
                <div className="stats-lb-me-copy">
                  <small>{t('leaderboardYourRank')}</small>
                  <strong>{boardData.me.display_name}</strong>
                </div>
                <b className="stats-lb-score">
                  {formatLeaderboardScore(boardData.me.score, scoreFormat, numberFormatter, t('milliseconds'))}
                </b>
              </div>
            )}

            {boardLoading ? (
              <div className="stats-empty-state">
                <p>{t('leaderboardLoading')}</p>
              </div>
            ) : !boardData || boardData.status === 'offline' ? (
              <div className="stats-empty-state">
                <div className="stats-empty-icon">
                  <Icon name="trophy" />
                </div>
                <p>{t('leaderboardOffline')}</p>
              </div>
            ) : boardData.status === 'not_found' ? (
              <div className="stats-empty-state">
                <div className="stats-empty-icon">
                  <Icon name="trophy" />
                </div>
                <p>{t('leaderboardNotCreated')}</p>
              </div>
            ) : boardData.entries.length === 0 ? (
              <div className="stats-empty-state">
                <div className="stats-empty-icon">
                  <Icon name="trophy" />
                </div>
                <p>{t('leaderboardEmpty')}</p>
              </div>
            ) : (
              <>
                <div className="stats-lb-list">
                  {boardData.entries.map((entry) => (
                    <div
                      key={`${entry.rank}-${entry.user_id ?? entry.display_name}`}
                      className={`stats-lb-row ${entry.is_viewer ? 'is-viewer' : ''}`}
                    >
                      <span className={`stats-lb-rank ${entry.rank <= 3 ? `is-top-${entry.rank}` : ''}`}>
                        {numberFormatter.format(entry.rank)}
                      </span>
                      <PortalAvatar src={entry.avatar_url} name={entry.display_name} size={30} />
                      <div className="stats-lb-player">
                        <strong>{entry.display_name}</strong>
                        {entry.is_viewer && <span className="stats-lb-you-badge">{t('leaderboardYou')}</span>}
                      </div>
                      <b className="stats-lb-score">
                        {formatLeaderboardScore(entry.score, scoreFormat, numberFormatter, t('milliseconds'))}
                      </b>
                    </div>
                  ))}
                </div>
                {boardData.pages > 1 && (
                  <div className="stats-lb-pagination">
                    <button
                      type="button"
                      className="stats-lb-chip"
                      disabled={boardPage <= 1}
                      onClick={() => {
                        playTapSound();
                        setBoardPage((p) => Math.max(1, p - 1));
                      }}
                    >
                      {t('leaderboardPrev')}
                    </button>
                    <span>
                      {t('leaderboardPageOf', {
                        page: numberFormatter.format(boardPage),
                        pages: numberFormatter.format(boardData.pages),
                      })}
                    </span>
                    <button
                      type="button"
                      className="stats-lb-chip"
                      disabled={boardPage >= boardData.pages}
                      onClick={() => {
                        playTapSound();
                        setBoardPage((p) => Math.min(boardData.pages, p + 1));
                      }}
                    >
                      {t('leaderboardNext')}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'achievements' && (
          <div className="stats-panel stats-achievements">
            <div className="stats-achievements-head">
              <div>
                <h2>{t('achievements')}</h2>
              </div>
              <span className="stats-achievements-count">
                {t('achievementsUnlocked', {
                  count: numberFormatter.format(unlockedCount),
                  total: numberFormatter.format(mergedAchievements.length),
                })}
              </span>
            </div>
            <div className="stats-achievements-grid">
              {mergedAchievements.map((ach) => (
                <div className={`stats-achievement-card ${ach.unlocked ? 'is-unlocked' : ''}`} key={ach.code}>
                  <div className="stats-achievement-top">
                    <strong>{t(ach.titleKey)}</strong>
                    <span>{numberFormatter.format(ach.progress)}%</span>
                  </div>
                  <p>{t(ach.descKey)}</p>
                  <div className="stats-game-progress" aria-hidden="true">
                    <span style={{ width: `${ach.progress}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'stats' && (
          <div className="stats-panel">
            {totalPlayed === 0 ? (
              <div className="stats-empty-state">
                <div className="stats-empty-icon">
                  <Icon name="trophy" />
                </div>
                <p>{t('noStatsYet')}</p>
              </div>
            ) : (
              <>
                <div className="stats-overview">
                  <div
                    className="stats-win-ring"
                    style={{
                      background: `conic-gradient(var(--acid) ${overallWinRate}%, var(--surface-tint) 0)`,
                    }}
                  >
                    <div>
                      <strong>{numberFormatter.format(overallWinRate)}%</strong>
                      <span>{t('winRate')}</span>
                    </div>
                  </div>
                  <div className="stats-summary-grid">
                    <div className="stats-summary-card">
                      <span className="stats-summary-val stats-highlight">{numberFormatter.format(totalWins)}</span>
                      <span className="stats-summary-label">{t('totalWins')}</span>
                    </div>
                    <div className="stats-summary-card">
                      <span className="stats-summary-val">{numberFormatter.format(totalPlayed)}</span>
                      <span className="stats-summary-label">{t('totalMatches')}</span>
                    </div>
                    <div className="stats-summary-card">
                      <span className="stats-summary-val">{numberFormatter.format(bestOverallStreak)}</span>
                      <span className="stats-summary-label">{t('bestStreak')}</span>
                    </div>
                  </div>
                </div>

                <div className="stats-games-list">
                  {GAME_KEYS.filter((k) => stats[k].played > 0).map((key) => {
                    const item = stats[key];
                    const winRate = item.played > 0 ? Math.round((item.wins / item.played) * 100) : 0;
                    const botWinsTotal = item.winsByDifficulty.easy + item.winsByDifficulty.normal + item.winsByDifficulty.hard;
                    return (
                      <div className={`stats-game-row theme-${key}`} key={key}>
                        <div className="stats-game-header">
                          <span className="stats-game-name">
                            <Icon name={gameIcon(key)} />
                            <strong>{gameTitle(key, t)}</strong>
                          </span>
                          <span className="stats-game-winrate">{numberFormatter.format(winRate)}%</span>
                        </div>
                        <div className="stats-game-progress" aria-hidden="true">
                          <span style={{ width: `${winRate}%` }} />
                        </div>
                        <div className="stats-game-metrics">
                          <div className="stats-metric">
                            <small>{t('gamesPlayed')}</small>
                            <b>{numberFormatter.format(item.played)}</b>
                          </div>
                          <div className="stats-metric">
                            <small>{t('winsLabel')}</small>
                            <b className="stats-wins-val">{numberFormatter.format(item.wins)}</b>
                          </div>
                          <div className="stats-metric">
                            <small>{t('lossesLabel')}</small>
                            <b>{numberFormatter.format(item.losses)}</b>
                          </div>
                          <div className="stats-metric">
                            <small>{t('drawsLabel')}</small>
                            <b>{numberFormatter.format(item.draws)}</b>
                          </div>
                          <div className="stats-metric">
                            <small>{t('bestStreak')}</small>
                            <b>{numberFormatter.format(item.bestStreak)}</b>
                          </div>
                          {key === 'reaction' && item.bestReactionMs && (
                            <div className="stats-metric stats-metric-reflex">
                              <small>{t('fastestReaction')}</small>
                              <b>
                                {numberFormatter.format(item.bestReactionMs)} {t('milliseconds')}
                              </b>
                            </div>
                          )}
                        </div>
                        {botWinsTotal > 0 && (
                          <div className="stats-difficulty-wins">
                            <span className="stats-difficulty-label">{t('winsByDifficulty')}</span>
                            <div>
                              {DIFFICULTIES.map((diff) => (
                                <span className={`stats-difficulty-chip difficulty-${diff}`} key={diff}>
                                  <small>{t(diff)}</small>
                                  <b>{numberFormatter.format(item.winsByDifficulty[diff])}</b>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        <div className="stats-actions">
          {tab === 'stats' && totalPlayed > 0 && (
            <button type="button" className={`stats-reset-btn ${confirmReset ? 'is-confirming' : ''}`} onClick={handleReset}>
              <Icon name="trash" />
              {t(confirmReset ? 'confirmResetStats' : 'resetStats')}
            </button>
          )}
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              playTapSound();
              onBack();
            }}
          >
            {t('backToMenuAction')}
          </button>
        </div>
      </section>
    </main>
  );
}
