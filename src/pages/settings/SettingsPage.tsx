import { useEffect, useState } from 'react';
import { animateIn } from '../../app/animation';
import { Settings, SettingKey } from '../../app/settings';
import { ConnectionStatus, Icon, PortalAvatar } from '../../components/react-layout';
import { useI18n, type TranslationKey } from '../../app/i18n';
import { LanguageSelect } from '../../components/LanguageSelect';
import { playTapSound } from '../../app/sfx';
import {
  getPortalClientId,
  getPortalDisplayName,
  getPortalStoreUrl,
  hasEnvPortalClientId,
  logoutPortal,
  setPortalClientId,
  startPortalLogin,
  updatePortalDisplayName,
  type PortalSession,
  type PortalStatus,
} from '../../app/portal';
import './settings.css';

type SettingOption = { key: SettingKey; label: TranslationKey; description: TranslationKey };

const OPTIONS: SettingOption[] = [
  { key: 'animations', label: 'animations', description: 'animationsDescription' },
  { key: 'music', label: 'musicSetting', description: 'musicDescription' },
  { key: 'sfx', label: 'sfxSetting', description: 'sfxDescription' },
  { key: 'haptics', label: 'haptics', description: 'hapticsDescription' },
];

export function SettingsPage({
  settings,
  portalSession,
  portalStatus,
  portalError,
  onPortalSessionChange,
  onChange,
  onBack,
}: {
  settings: Settings;
  portalSession: PortalSession | null;
  portalStatus: PortalStatus;
  portalError: string | null;
  onPortalSessionChange: (session: PortalSession | null) => void;
  onChange: (key: SettingKey) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [clientId, setClientId] = useState(() => getPortalClientId());
  const [localError, setLocalError] = useState<string | null>(null);
  const portalName = getPortalDisplayName(portalSession?.profile);
  const [displayNameDraft, setDisplayNameDraft] = useState(portalName);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const envClientConfigured = hasEnvPortalClientId();

  useEffect(() => animateIn('.settings-intro > *, .settings-row, .settings-note, .settings-version, .settings-back'), []);

  useEffect(() => {
    setDisplayNameDraft(portalName);
    setNameFeedback(null);
  }, [portalName]);

  const activeError = localError || portalError;

  const syncHint = (() => {
    if (!portalSession) return null;
    if (portalStatus.sync === 'needs_reconnect') return t('portalNeedsReconnect');
    if (portalStatus.connection !== 'online') return t('portalSyncOffline');
    if (portalStatus.sync === 'syncing') return t('portalSyncing');
    if (portalStatus.sync === 'error') return t('portalSyncError');
    if (portalStatus.sync === 'synced') return t('portalSynced');
    return null;
  })();

  const handleSignIn = async () => {
    playTapSound();
    setLocalError(null);
    if (!envClientConfigured) {
      setPortalClientId(clientId);
    }
    try {
      await startPortalLogin();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to start Portal sign-in');
    }
  };

  const handleSignOut = async () => {
    playTapSound();
    await logoutPortal();
    onPortalSessionChange(null);
  };

  const handleSaveName = async () => {
    const trimmed = displayNameDraft.trim();
    if (!trimmed || trimmed === portalName || nameSaving) return;
    playTapSound();
    setNameSaving(true);
    setNameFeedback(null);
    const { session, ok } = await updatePortalDisplayName(trimmed);
    setNameSaving(false);
    if (ok && session) {
      onPortalSessionChange(session);
      setNameFeedback({ kind: 'ok', text: t('portalNameSaved') });
    } else {
      setNameFeedback({ kind: 'err', text: t('portalNameError') });
    }
  };

  return (
    <main className="shell settings-screen">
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
        <span className="topbar-title">{t('settings')}</span>
        <span className="topbar-spacer" aria-hidden="true" />
        <ConnectionStatus state={portalStatus.connection} />
      </header>
      <section className="settings-intro">
        <div className="eyebrow align-left">
          <span className="eyebrow-line" /> {t('yourArcade')}
        </div>
        <h1>
          {t('makeIt')}
          <br />
          <em>{t('yours')}</em>
        </h1>
        <p>{t('settingsIntro')}</p>
      </section>
      <section className="settings-list" aria-label={t('gamePreferences')}>
        <div className="settings-row settings-portal-row">
          <div className="settings-copy">
            <div className="settings-portal-head">
              {portalSession && (
                <PortalAvatar src={portalSession.profile.avatarUrl} name={portalName || portalSession.profile.sub} size={36} />
              )}
              <div className="settings-portal-meta">
                <strong>{t('portalAccount')}</strong>
                <span>
                  {portalSession
                    ? t('portalConnectedAs', {
                        name: portalName || portalSession.profile.sub,
                      })
                    : t('portalAccountDescription')}
                </span>
              </div>
            </div>
            {syncHint && (
              <small
                className={`settings-portal-sync ${portalStatus.sync === 'needs_reconnect' || portalStatus.sync === 'error' ? 'is-warn' : ''}`}
              >
                {syncHint}
              </small>
            )}
            {portalSession && (
              <div className="settings-portal-name-form">
                <input
                  type="text"
                  value={displayNameDraft}
                  maxLength={20}
                  aria-label={t('portalDisplayNameLabel')}
                  placeholder={t('portalDisplayNameLabel')}
                  onChange={(event) => {
                    setDisplayNameDraft(event.target.value);
                    setNameFeedback(null);
                  }}
                />
                <button
                  type="button"
                  className="settings-portal-save-btn"
                  disabled={nameSaving || !displayNameDraft.trim() || displayNameDraft.trim() === portalName}
                  onClick={handleSaveName}
                >
                  {t('portalSaveName')}
                </button>
              </div>
            )}
            {nameFeedback && (
              <small className={nameFeedback.kind === 'err' ? 'settings-portal-error' : 'settings-portal-sync'}>{nameFeedback.text}</small>
            )}
            {!portalSession && !envClientConfigured && (
              <div className="settings-portal-client">
                <input
                  type="text"
                  value={clientId}
                  placeholder={t('portalClientIdPlaceholder')}
                  aria-label={t('portalClientIdLabel')}
                  autoComplete="off"
                  onChange={(event) => {
                    const next = event.target.value;
                    setClientId(next);
                    setPortalClientId(next);
                  }}
                />
                <small>{t('portalClientIdHint')}</small>
              </div>
            )}
            {activeError && <small className="settings-portal-error">{t('portalError', { error: activeError })}</small>}
          </div>
          <div className="settings-portal-actions">
            {portalSession ? (
              <>
                {portalStatus.sync === 'needs_reconnect' && (
                  <button type="button" className="settings-portal-btn" onClick={handleSignIn}>
                    {t('portalReconnect')}
                  </button>
                )}
                <button type="button" className="settings-portal-btn is-connected" onClick={handleSignOut}>
                  {t('portalSignOut')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="settings-portal-btn"
                disabled={!envClientConfigured && !clientId.trim()}
                onClick={handleSignIn}
              >
                {t('portalSignIn')}
              </button>
            )}
          </div>
        </div>
        <div className="settings-row settings-language-row">
          <div className="settings-copy">
            <strong>{t('language')}</strong>
            <span>{t('languageDescription')}</span>
          </div>
          <LanguageSelect />
        </div>
        {OPTIONS.map((option) => (
          <div className="settings-row" key={option.key}>
            <div className="settings-copy">
              <strong>{t(option.label)}</strong>
              <span>{t(option.description)}</span>
            </div>
            <button
              type="button"
              className={`settings-switch ${settings[option.key] ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings[option.key]}
              aria-label={t(option.label)}
              onClick={() => {
                playTapSound();
                onChange(option.key);
              }}
            >
              <span className="switch-thumb" />
              <span className="sr-only">{t(settings[option.key] ? 'on' : 'off')}</span>
            </button>
          </div>
        ))}
        <a className="settings-row settings-link-row" href={getPortalStoreUrl()} target="_blank" rel="noreferrer">
          <div className="settings-copy">
            <strong>{t('portalStoreLink')}</strong>
            <span>portal.app.mcheraghi.ir/games/arcado</span>
          </div>
          <Icon name="external" />
        </a>
      </section>
      <p className="settings-note">{t('settingsNote')}</p>
      <p className="settings-version">
        {t('version', { version: __APP_RELEASE__ })} · {t('build', { build: __APP_COMMIT__ })}
      </p>
      <button
        type="button"
        className="text-btn settings-back"
        onClick={() => {
          playTapSound();
          onBack();
        }}
      >
        {t('backToMenuAction')} <Icon name="arrow" />
      </button>
    </main>
  );
}
