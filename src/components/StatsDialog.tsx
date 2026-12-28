import { useEffect, useState, type ReactElement } from 'react';
import { useI18n } from '../app/i18n';
import { Icon, PortalAvatar, PortalStatusBadge } from './react-layout';
import { loadStats, type AllStats } from '../app/stats';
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

type StatsTab = 'leaderboard' | 'achievements';

function formatLeaderboardScore(score: number, format: LeaderboardScoreFormat, formatter: Intl.NumberFormat, msUnit: string): string {
  if (format === 'time_ms') {
    return `${formatter.format(score)} ${msUnit}`;
  }
  return formatter.format(score);
}

export function StatsPage({
  portalSession,
  portalStatus,
  onOpenPortal,
  onBack,
}: {
  portalSession: PortalSession | null;
  portalStatus: PortalStatus;
  onOpenPortal: () => void;
  onBack: () => void;
}): ReactElement {
  const { language, t } = useI18n();
  const [tab, setTab] = useState<StatsTab>('leaderboard');
  const [stats, setStats] = useState<AllStats>(() => loadStats());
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
        <PortalStatusBadge
          session={portalSession}
          status={portalStatus}
          onClick={() => {
            playTapSound();
            onOpenPortal();
          }}
        />
        <button type="button" className="icon-btn" onClick={handleRefresh} aria-label={t('refresh')}>
          <Icon name="refresh" />
        </button>
      </header>

      <section className="stats-page-intro">
        <div className="eyebrow align-left">
          <Icon name="trophy" /> {t('statsTitle')}
        </div>
        <div className="stats-intro-head">
          <h1>{tab === 'leaderboard' ? t('tabLeaderboard') : t('tabAchievements')}</h1>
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
        {(['leaderboard', 'achievements'] as const).map((key) => (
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
            {t(key === 'leaderboard' ? 'tabLeaderboard' : 'tabAchievements')}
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

        <div className="stats-actions">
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
