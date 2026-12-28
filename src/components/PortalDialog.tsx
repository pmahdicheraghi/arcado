import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Icon, PortalAvatar } from './react-layout';
import { useI18n } from '../app/i18n';
import { playTapSound } from '../app/sfx';
import {
  getPortalClientId,
  getPortalDisplayName,
  hasEnvPortalClientId,
  logoutPortal,
  setPortalClientId,
  startPortalLogin,
  type PortalSession,
  type PortalStatus,
} from '../app/portal';

export function PortalDialog({
  portalSession,
  portalStatus,
  portalError,
  onPortalSessionChange,
  onClose,
}: {
  portalSession: PortalSession | null;
  portalStatus: PortalStatus;
  portalError: string | null;
  onPortalSessionChange: (session: PortalSession | null) => void;
  onClose: () => void;
}): ReactElement {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [clientId, setClientId] = useState(() => getPortalClientId());
  const [localError, setLocalError] = useState<string | null>(null);
  const envClientConfigured = hasEnvPortalClientId();
  const portalName = getPortalDisplayName(portalSession?.profile);
  const activeError = localError || portalError;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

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
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="setup-dialog portal-dialog"
      aria-labelledby="portal-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="setup-dialog-card">
        <button
          type="button"
          className="setup-close"
          onClick={() => {
            playTapSound();
            onClose();
          }}
          aria-label={t('closePortalDialog')}
        >
          ×
        </button>

        <div className="setup-eyebrow">{t('portalAccount')}</div>

        {portalSession ? (
          <div className="portal-dialog-profile">
            <PortalAvatar src={portalSession.profile.avatarUrl} name={portalName || portalSession.profile.sub} size={48} />
            <div className="portal-dialog-profile-copy">
              <h2 id="portal-dialog-title">{portalName || portalSession.profile.sub}</h2>
              {portalSession.profile.username && <span>@{portalSession.profile.username}</span>}
            </div>
          </div>
        ) : (
          <>
            <h2 id="portal-dialog-title">{t('portalAccount')}</h2>
            <p>{t('portalAccountDescription')}</p>
          </>
        )}

        {syncHint && (
          <p
            className={`portal-dialog-status ${portalStatus.sync === 'needs_reconnect' || portalStatus.sync === 'error' ? 'is-warn' : ''}`}
          >
            {syncHint}
          </p>
        )}

        {!portalSession && !envClientConfigured && (
          <div className="settings-portal-client portal-dialog-client">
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

        {activeError && <small className="settings-portal-error portal-dialog-error">{t('portalError', { error: activeError })}</small>}

        <div className="setup-actions portal-dialog-actions">
          {portalSession ? (
            <>
              <button type="button" className="settings-portal-btn is-connected" onClick={handleSignOut}>
                {t('portalSignOut')}
              </button>
              {portalStatus.sync === 'needs_reconnect' && (
                <button type="button" className="primary-btn" onClick={handleSignIn}>
                  {t('portalReconnect')}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  playTapSound();
                  onClose();
                }}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!envClientConfigured && !clientId.trim()}
                onClick={handleSignIn}
                autoFocus
              >
                {t('portalSignIn')} <Icon name="arrow" />
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
