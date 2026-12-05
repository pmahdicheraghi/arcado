import { useEffect, useState, type ReactElement } from 'react';
import { useI18n } from '../app/i18n';
import { Icon } from './react-layout';
import { loadStats, type AllStats } from '../app/stats';
import {
  ACHIEVEMENTS,
  computeAchievementProgress,
  fetchPortalAchievements,
  type PortalSession,
  type RemoteAchievement,
} from '../app/portal';
import { playTapSound } from '../app/sfx';
import { animateIn } from '../app/animation';

export function StatsPage({
  portalSession,
  onBack,
}: {
  portalSession: PortalSession | null;
  onBack: () => void;
}): ReactElement {
  const { language, t } = useI18n();
  const [stats] = useState<AllStats>(() => loadStats());
  const [remoteAchievements, setRemoteAchievements] = useState<RemoteAchievement[]>([]);
  const numberFormatter = new Intl.NumberFormat(language === 'fa' ? 'fa-IR' : 'en');

  useEffect(() => animateIn('.stats-page-intro > *, .stats-achievements'), []);

  useEffect(() => {
    if (!portalSession) {
      setRemoteAchievements([]);
      return;
    }
    void fetchPortalAchievements().then(setRemoteAchievements);
  }, [portalSession]);

  const localProgress = computeAchievementProgress(stats);
  const mergedAchievements = ACHIEVEMENTS.map((def) => {
    const local = localProgress.find((p) => p.code === def.code)?.progress ?? 0;
    const remote = remoteAchievements.find((r) => r.code === def.code)?.progress ?? 0;
    const progress = Math.max(local, remote);
    return { ...def, progress, unlocked: progress >= 100 };
  });
  const unlockedCount = mergedAchievements.filter((a) => a.unlocked).length;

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
        <span className="topbar-title">{t('achievements')}</span>
        <span className="topbar-spacer" aria-hidden="true" />
      </header>

      <section className="stats-page-intro">
        <div className="eyebrow align-left">
          <Icon name="trophy" /> {t('achievements')}
        </div>
        <h1>{t('achievements')}</h1>
        <p>{portalSession ? t('portalSynced') : t('portalLocalOnly')}</p>
      </section>

      <section className="stats-page-content">
        <div className="stats-achievements">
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
