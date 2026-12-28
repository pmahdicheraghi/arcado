import {
  GAME_KEYS,
  loadStats,
  mergeStats,
  normalizeAllStats,
  saveStats,
  setOnStatsRecorded,
  type AllStats,
  type GameKey,
} from './stats.ts';

const DEFAULT_PORTAL_URL = 'https://portal.app.mcheraghi.ir';
const PORTAL_GAME_SLUG = 'arcado';
const PORTAL_SAVE_SLOT = 'stats-v1';
const STORAGE_SESSION_KEY = 'arcado-portal-session';
const STORAGE_PKCE_KEY = 'arcado-portal-pkce';
const STORAGE_CLIENT_ID_KEY = 'arcado-portal-client-id';
const STORAGE_SYNCED_ACH_KEY = 'arcado-portal-synced-achievements';
const STORAGE_SYNCED_LB_KEY = 'arcado-portal-synced-leaderboards';
const STORAGE_SAVE_VERSION_KEY = 'arcado-portal-save-version';
const STORAGE_STATS_KEY = 'side-quest-stats';
const REACHABILITY_TIMEOUT_MS = 5000;
const OAUTH_SCOPES = 'openid profile achievements:read achievements:write leaderboards:read leaderboards:write saves:read saves:write';

export interface PortalProfile {
  sub: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface PortalSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  profile: PortalProfile;
}

export type ConnectionState = 'online' | 'offline' | 'degraded';
export type PortalSyncState = 'idle' | 'syncing' | 'synced' | 'error' | 'needs_reconnect';

export interface PortalStatus {
  connection: ConnectionState;
  sync: PortalSyncState;
  lastSyncedAt: number | null;
  lastError: string | null;
}

export interface AchievementDefinition {
  code: string;
  titleKey: 'achFirstWin' | 'achWin10' | 'achStreak3' | 'achStreak5' | 'achHardWin' | 'achAllGames' | 'achReactionFast';
  descKey:
    'achFirstWinDesc' | 'achWin10Desc' | 'achStreak3Desc' | 'achStreak5Desc' | 'achHardWinDesc' | 'achAllGamesDesc' | 'achReactionFastDesc';
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  { code: 'first_win', titleKey: 'achFirstWin', descKey: 'achFirstWinDesc' },
  { code: 'win_10', titleKey: 'achWin10', descKey: 'achWin10Desc' },
  { code: 'streak_3', titleKey: 'achStreak3', descKey: 'achStreak3Desc' },
  { code: 'streak_5', titleKey: 'achStreak5', descKey: 'achStreak5Desc' },
  { code: 'hard_win', titleKey: 'achHardWin', descKey: 'achHardWinDesc' },
  { code: 'all_games_played', titleKey: 'achAllGames', descKey: 'achAllGamesDesc' },
  { code: 'reaction_fast', titleKey: 'achReactionFast', descKey: 'achReactionFastDesc' },
] as const;

export interface AchievementProgress {
  code: string;
  progress: number;
  unlocked: boolean;
}

export type LeaderboardCode = 'total_wins' | 'hard_wins' | 'best_streak' | 'reaction_best_ms';
export type LeaderboardSortOrder = 'asc' | 'desc';
export type LeaderboardScoreFormat = 'number' | 'time_ms';

export interface LeaderboardMeta {
  code: LeaderboardCode;
  sortOrder: LeaderboardSortOrder;
  scoreFormat: LeaderboardScoreFormat;
  titleKey: 'lbTotalWins' | 'lbHardWins' | 'lbBestStreak' | 'lbReactionFast';
  descKey: 'lbTotalWinsDesc' | 'lbHardWinsDesc' | 'lbBestStreakDesc' | 'lbReactionFastDesc';
}

export const LEADERBOARD_DEFINITIONS: readonly LeaderboardMeta[] = [
  {
    code: 'total_wins',
    sortOrder: 'desc',
    scoreFormat: 'number',
    titleKey: 'lbTotalWins',
    descKey: 'lbTotalWinsDesc',
  },
  {
    code: 'hard_wins',
    sortOrder: 'desc',
    scoreFormat: 'number',
    titleKey: 'lbHardWins',
    descKey: 'lbHardWinsDesc',
  },
  {
    code: 'best_streak',
    sortOrder: 'desc',
    scoreFormat: 'number',
    titleKey: 'lbBestStreak',
    descKey: 'lbBestStreakDesc',
  },
  {
    code: 'reaction_best_ms',
    sortOrder: 'asc',
    scoreFormat: 'time_ms',
    titleKey: 'lbReactionFast',
    descKey: 'lbReactionFastDesc',
  },
] as const;

export function computeAchievementProgress(stats: AllStats): AchievementProgress[] {
  const totalWins = GAME_KEYS.reduce((sum, k) => sum + (stats[k]?.wins ?? 0), 0);
  const bestStreak = Math.max(0, ...GAME_KEYS.map((k) => stats[k]?.bestStreak ?? 0));
  const hardWins = GAME_KEYS.reduce((sum, k) => sum + (stats[k]?.winsByDifficulty?.hard ?? 0), 0);
  const playedGames = GAME_KEYS.filter((k) => (stats[k]?.played ?? 0) > 0).length;
  const bestReactionMs = stats.reaction?.bestReactionMs;

  const raw: Array<[string, number]> = [
    ['first_win', totalWins >= 1 ? 100 : 0],
    ['win_10', Math.min(100, Math.round((totalWins / 10) * 100))],
    ['streak_3', bestStreak >= 3 ? 100 : Math.min(99, Math.round((bestStreak / 3) * 100))],
    ['streak_5', bestStreak >= 5 ? 100 : Math.min(99, Math.round((bestStreak / 5) * 100))],
    ['hard_win', hardWins >= 1 ? 100 : 0],
    ['all_games_played', GAME_KEYS.length > 0 ? Math.min(100, Math.round((playedGames / GAME_KEYS.length) * 100)) : 0],
    ['reaction_fast', typeof bestReactionMs === 'number' && bestReactionMs > 0 && bestReactionMs <= 250 ? 100 : 0],
  ];

  return raw.map(([code, progress]) => ({
    code,
    progress,
    unlocked: progress >= 100,
  }));
}

export function getNewlyUnlockedAchievements(
  prevStats: AllStats,
  nextStats: AllStats,
  alreadyUnlockedCodes?: ReadonlySet<string>,
): AchievementDefinition[] {
  const prevMap = new Map(computeAchievementProgress(prevStats).map((item) => [item.code, item.unlocked]));
  const nextItems = computeAchievementProgress(nextStats);
  return ACHIEVEMENTS.filter((def) => {
    const next = nextItems.find((item) => item.code === def.code);
    if (!next?.unlocked) return false;
    if (prevMap.get(def.code)) return false;
    if (alreadyUnlockedCodes?.has(def.code)) return false;
    return true;
  });
}

export function computeLeaderboardScores(stats: AllStats): Array<{ code: LeaderboardCode; score: number }> {
  const totalBotWins = GAME_KEYS.reduce(
    (sum: number, k: GameKey) =>
      sum + (stats[k]?.winsByDifficulty?.easy ?? 0) + (stats[k]?.winsByDifficulty?.normal ?? 0) + (stats[k]?.winsByDifficulty?.hard ?? 0),
    0,
  );
  const hardWins = GAME_KEYS.reduce((sum: number, k: GameKey) => sum + (stats[k]?.winsByDifficulty?.hard ?? 0), 0);
  const bestBotStreak = Math.max(0, ...GAME_KEYS.map((k: GameKey) => stats[k]?.botBestStreak ?? 0));
  const bestReactionMs = stats.reaction?.bestReactionMs;

  const scores: Array<{ code: LeaderboardCode; score: number }> = [];
  if (totalBotWins > 0) scores.push({ code: 'total_wins', score: totalBotWins });
  if (hardWins > 0) scores.push({ code: 'hard_wins', score: hardWins });
  if (bestBotStreak > 0) scores.push({ code: 'best_streak', score: bestBotStreak });
  if (typeof bestReactionMs === 'number' && bestReactionMs > 0) {
    scores.push({ code: 'reaction_best_ms', score: Math.round(bestReactionMs) });
  }
  return scores;
}

export function shouldSubmitLeaderboardScore(previous: number | undefined, next: number, sortOrder: LeaderboardSortOrder): boolean {
  if (!Number.isFinite(next) || next <= 0) return false;
  if (previous === undefined || !Number.isFinite(previous)) return true;
  return sortOrder === 'asc' ? next < previous : next > previous;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getEnv(key: 'VITE_PORTAL_URL' | 'VITE_PORTAL_CLIENT_ID'): string {
  // Static property access is required so Vite replaces import.meta.env.VITE_* at build/dev time.
  const value = key === 'VITE_PORTAL_URL' ? import.meta.env?.VITE_PORTAL_URL : import.meta.env?.VITE_PORTAL_CLIENT_ID;
  return (value ?? '').trim();
}

export function getPortalBaseUrl(): string {
  return (getEnv('VITE_PORTAL_URL') || DEFAULT_PORTAL_URL).replace(/\/+$/, '');
}

export function getPortalStoreUrl(): string {
  return `${getPortalBaseUrl()}/games/${PORTAL_GAME_SLUG}`;
}

export function resolvePortalUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${getPortalBaseUrl()}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function getPortalApiBaseUrl(): string {
  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (isDev && typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    return '/portal-proxy';
  }
  return getPortalBaseUrl();
}

export function hasEnvPortalClientId(): boolean {
  return getEnv('VITE_PORTAL_CLIENT_ID').length > 0;
}

export function getPortalClientId(): string {
  const fromEnv = getEnv('VITE_PORTAL_CLIENT_ID');
  if (fromEnv) return fromEnv;
  try {
    return (localStorage.getItem(STORAGE_CLIENT_ID_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function setPortalClientId(clientId: string): void {
  try {
    const trimmed = clientId.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_CLIENT_ID_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_CLIENT_ID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadPortalSession(): PortalSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PortalSession>;
    if (typeof parsed.accessToken !== 'string' || !parsed.profile?.sub) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
      profile: {
        ...parsed.profile,
        avatarUrl: resolvePortalUrl(parsed.profile.avatarUrl),
      },
    };
  } catch {
    return null;
  }
}

function savePortalSession(session: PortalSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    } else {
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getPortalDisplayName(profile: PortalProfile | undefined | null): string {
  if (!profile) return '';
  return (profile.displayName || profile.username || '').trim();
}

// --- Connection & Sync Status Store ---

type StatusListener = (status: PortalStatus) => void;
type StatsUpdatedListener = (stats: AllStats) => void;
type AchievementUnlockedListener = (achievements: AchievementDefinition[]) => void;

const statusListeners = new Set<StatusListener>();
const statsUpdatedListeners = new Set<StatsUpdatedListener>();
const achievementUnlockedListeners = new Set<AchievementUnlockedListener>();
let sessionExpiredHandler: (() => void) | null = null;
let sessionUpdatedHandler: ((session: PortalSession) => void) | null = null;
let listenersBound = false;

let currentStatus: PortalStatus = {
  connection: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
  sync: 'idle',
  lastSyncedAt: null,
  lastError: null,
};

function updateStatus(patch: Partial<PortalStatus>): void {
  const next: PortalStatus = { ...currentStatus, ...patch };
  if (
    next.connection === currentStatus.connection &&
    next.sync === currentStatus.sync &&
    next.lastSyncedAt === currentStatus.lastSyncedAt &&
    next.lastError === currentStatus.lastError
  ) {
    return;
  }
  currentStatus = next;
  statusListeners.forEach((listener) => listener(currentStatus));
}

export function getPortalStatus(): PortalStatus {
  return currentStatus;
}

export function subscribePortalStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function subscribeStatsUpdated(listener: StatsUpdatedListener): () => void {
  statsUpdatedListeners.add(listener);
  return () => {
    statsUpdatedListeners.delete(listener);
  };
}

export function subscribeAchievementUnlocked(listener: AchievementUnlockedListener): () => void {
  achievementUnlockedListeners.add(listener);
  return () => {
    achievementUnlockedListeners.delete(listener);
  };
}

export function setOnPortalSessionExpired(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

export function setOnPortalSessionUpdated(handler: ((session: PortalSession) => void) | null): void {
  sessionUpdatedHandler = handler;
}

async function fetchWithTimeout(input: string, init?: RequestInit, timeoutMs = REACHABILITY_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: init?.signal ?? controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let reachabilityPromise: Promise<ConnectionState> | null = null;

export function checkPortalReachability(): Promise<ConnectionState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    updateStatus({ connection: 'offline' });
    return Promise.resolve('offline');
  }
  if (reachabilityPromise) return reachabilityPromise;

  // Use a CORS-enabled public endpoint (/v1/games/arcado); /healthz does not emit Access-Control-Allow-Origin.
  reachabilityPromise = fetchWithTimeout(`${getPortalApiBaseUrl()}/v1/games/${PORTAL_GAME_SLUG}`, { cache: 'no-store' })
    .then((res) => {
      const state: ConnectionState = res.ok || res.status < 500 ? 'online' : 'degraded';
      updateStatus({ connection: state });
      return state;
    })
    .catch(() => {
      const state: ConnectionState = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'degraded';
      updateStatus({ connection: state });
      return state;
    })
    .finally(() => {
      reachabilityPromise = null;
    });

  return reachabilityPromise;
}

export function initPortalSyncLifecycle(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;

  setOnStatsRecorded((stats, prevStats) => {
    const syncedMap = loadNumberMap(STORAGE_SYNCED_ACH_KEY);
    const alreadyUnlocked = new Set(
      Object.entries(syncedMap)
        .filter(([, p]) => p >= 100)
        .map(([code]) => code),
    );
    const unlocked = getNewlyUnlockedAchievements(prevStats, stats, alreadyUnlocked);
    if (unlocked.length > 0) {
      achievementUnlockedListeners.forEach((listener) => listener(unlocked));
    }
    void syncAllToPortal(stats);
  });

  const handleOnline = () => {
    void checkPortalReachability().then((state) => {
      if (state === 'online' && loadPortalSession()) {
        void syncAllToPortal();
      }
    });
  };
  const handleOffline = () => {
    updateStatus({ connection: 'offline' });
  };
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      void checkPortalReachability().then((state) => {
        if (state === 'online' && loadPortalSession()) {
          void syncAllToPortal();
        }
      });
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibility);
}

// --- OAuth2 PKCE ---

function getRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

function randomUrlSafe(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function startPortalLogin(): Promise<void> {
  const clientId = getPortalClientId();
  if (!clientId) {
    throw new Error('Portal client_id is not configured.');
  }

  const codeVerifier = randomUrlSafe(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const state = randomUrlSafe(24);
  const redirectUri = getRedirectUri();

  localStorage.setItem(STORAGE_PKCE_KEY, JSON.stringify({ codeVerifier, state, redirectUri }));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    scope: OAUTH_SCOPES,
    state,
  });

  window.location.assign(`${getPortalBaseUrl()}/oauth/authorize?${params.toString()}`);
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

interface UserInfoResponse {
  sub?: string;
  preferred_username?: string;
  username?: string;
  name?: string;
  display_name?: string;
  picture?: string;
  avatar_url?: string;
}

async function fetchUserProfile(accessToken: string): Promise<PortalProfile> {
  const res = await fetchWithTimeout(`${getPortalApiBaseUrl()}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch user profile (${res.status})`);
  }
  const data = (await res.json()) as UserInfoResponse;
  return {
    sub: data.sub ?? '',
    username: data.preferred_username || data.username,
    displayName: data.display_name || data.name || data.preferred_username || data.username,
    avatarUrl: resolvePortalUrl(data.avatar_url || data.picture),
  };
}

let pendingCallbackPromise: Promise<{ session: PortalSession | null; error?: string }> | null = null;

export function handlePortalCallbackIfPresent(): Promise<{
  session: PortalSession | null;
  error?: string;
}> {
  if (pendingCallbackPromise) return pendingCallbackPromise;
  pendingCallbackPromise = runPortalCallback();
  return pendingCallbackPromise;
}

async function runPortalCallback(): Promise<{
  session: PortalSession | null;
  error?: string;
}> {
  if (typeof window === 'undefined') return { session: null };
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const code = params.get('code');
  const state = params.get('state');

  if (!error && !code) {
    return { session: loadPortalSession() };
  }

  window.history.replaceState(window.history.state, '', window.location.pathname);

  if (error) {
    localStorage.removeItem(STORAGE_PKCE_KEY);
    return { session: loadPortalSession(), error: params.get('error_description') || error };
  }

  const rawPkce = localStorage.getItem(STORAGE_PKCE_KEY);
  localStorage.removeItem(STORAGE_PKCE_KEY);
  if (!rawPkce || !code) {
    return { session: loadPortalSession(), error: 'Missing PKCE state' };
  }

  let pkce: { codeVerifier: string; state: string; redirectUri: string };
  try {
    pkce = JSON.parse(rawPkce) as { codeVerifier: string; state: string; redirectUri: string };
  } catch {
    return { session: loadPortalSession(), error: 'Corrupted PKCE state' };
  }

  if (!state || state !== pkce.state) {
    return { session: loadPortalSession(), error: 'Invalid OAuth state' };
  }

  const clientId = getPortalClientId();
  if (!clientId) {
    return { session: loadPortalSession(), error: 'Missing Portal client_id' };
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: pkce.redirectUri,
    code_verifier: pkce.codeVerifier,
  });

  const tokenRes = await fetchWithTimeout(`${getPortalApiBaseUrl()}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!tokenRes.ok) {
    return { session: loadPortalSession(), error: `Token exchange failed (${tokenRes.status})` };
  }

  const tokens = (await tokenRes.json()) as TokenResponse;
  const profile = await fetchUserProfile(tokens.access_token);
  const session: PortalSession = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    profile,
  };
  savePortalSession(session);
  updateStatus({ connection: 'online', sync: 'idle', lastError: null });
  return { session };
}

// Single-flight refresh lock so parallel portalFetch calls never race on rotating refresh_token.
let refreshPromise: Promise<PortalSession | null> | null = null;

function expireSession(): void {
  savePortalSession(null);
  updateStatus({ sync: 'idle', lastError: null });
  sessionExpiredHandler?.();
}

async function refreshSession(session: PortalSession): Promise<PortalSession | null> {
  if (refreshPromise) return refreshPromise;
  const clientId = getPortalClientId();
  if (!session.refreshToken || !clientId) {
    expireSession();
    return null;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetchWithTimeout(`${getPortalApiBaseUrl()}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: session.refreshToken!,
        }),
      });
      if (res.status === 400 || res.status === 401) {
        updateStatus({ connection: 'online' });
        expireSession();
        return null;
      }
      if (!res.ok) {
        updateStatus({ connection: 'degraded' });
        return null;
      }
      const tokens = (await res.json()) as TokenResponse;
      const latest = loadPortalSession() ?? session;
      const next: PortalSession = {
        ...latest,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? latest.refreshToken,
        expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      };
      savePortalSession(next);
      updateStatus({ connection: 'online' });
      return next;
    } catch {
      updateStatus({
        connection: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'degraded',
      });
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function portalFetch(path: string, init?: RequestInit): Promise<Response | null> {
  let session = loadPortalSession();
  if (!session) return null;

  if (session.expiresAt > 0 && Date.now() > session.expiresAt - 30_000) {
    session = await refreshSession(session);
    if (!session) return null;
  }

  const doFetch = (token: string) =>
    fetchWithTimeout(`${getPortalApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });

  let res: Response;
  try {
    res = await doFetch(session.accessToken);
  } catch {
    updateStatus({
      connection: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'degraded',
    });
    return null;
  }

  updateStatus({ connection: res.status >= 500 ? 'degraded' : 'online' });

  if (res.status === 401) {
    if (!session.refreshToken) {
      expireSession();
      return null;
    }
    const refreshed = await refreshSession(session);
    if (!refreshed) return null;
    try {
      res = await doFetch(refreshed.accessToken);
      updateStatus({ connection: res.status >= 500 ? 'degraded' : 'online' });
      if (res.status === 401) {
        expireSession();
        return null;
      }
    } catch {
      updateStatus({
        connection: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'degraded',
      });
      return null;
    }
  }

  return res;
}

function clearPortalSyncCaches(): void {
  try {
    localStorage.removeItem(STORAGE_SYNCED_ACH_KEY);
    localStorage.removeItem(STORAGE_SYNCED_LB_KEY);
    localStorage.removeItem(STORAGE_SAVE_VERSION_KEY);
  } catch {
    // Ignore
  }
}

export async function logoutPortal(): Promise<void> {
  const session = loadPortalSession();
  const clientId = getPortalClientId();

  // Best-effort push so switching accounts on a shared device does not lose the departing user's stats.
  let syncedBeforeLogout = false;
  if (session) {
    try {
      syncedBeforeLogout = await syncCloudSave();
    } catch {
      syncedBeforeLogout = false;
    }
  }

  savePortalSession(null);
  clearPortalSyncCaches();
  if (syncedBeforeLogout) {
    try {
      localStorage.removeItem(STORAGE_STATS_KEY);
    } catch {
      // Ignore
    }
  }
  updateStatus({ sync: 'idle', lastSyncedAt: null, lastError: null });

  if (session?.refreshToken && clientId) {
    try {
      await fetchWithTimeout(`${getPortalApiBaseUrl()}/oauth/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          token: session.refreshToken,
        }),
      });
    } catch {
      // Best-effort revocation
    }
  }
}

export async function refreshPortalProfile(): Promise<PortalSession | null> {
  const res = await portalFetch('/oauth/userinfo');
  if (!res?.ok) return null;
  try {
    const data = (await res.json()) as UserInfoResponse;
    const current = loadPortalSession();
    if (!current) return null;
    const nextProfile: PortalProfile = {
      sub: data.sub || current.profile.sub,
      username: data.preferred_username || data.username || current.profile.username,
      displayName: data.display_name || data.name || data.preferred_username || data.username || current.profile.displayName,
      avatarUrl: resolvePortalUrl(data.avatar_url || data.picture),
    };
    const unchanged =
      nextProfile.sub === current.profile.sub &&
      nextProfile.username === current.profile.username &&
      nextProfile.displayName === current.profile.displayName &&
      nextProfile.avatarUrl === current.profile.avatarUrl;
    if (unchanged) return current;
    const next: PortalSession = { ...current, profile: nextProfile };
    savePortalSession(next);
    sessionUpdatedHandler?.(next);
    return next;
  } catch {
    return null;
  }
}

// --- Sync Helpers ---

function loadNumberMap(key: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function saveNumberMap(key: string, map: Record<string, number>): void {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

function loadSaveVersion(): string | null {
  try {
    return localStorage.getItem(STORAGE_SAVE_VERSION_KEY);
  } catch {
    return null;
  }
}

function setSaveVersion(version: string | null): void {
  try {
    if (!version) localStorage.removeItem(STORAGE_SAVE_VERSION_KEY);
    else localStorage.setItem(STORAGE_SAVE_VERSION_KEY, version);
  } catch {
    // Ignore
  }
}

async function syncCloudSave(inputStats?: AllStats): Promise<boolean> {
  if (!loadPortalSession()) return false;
  let local = inputStats ?? loadStats();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const getRes = await portalFetch(`/v1/saves/${PORTAL_SAVE_SLOT}`);
    if (!getRes) return false;

    if (getRes.status === 403) {
      updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
      return false;
    }

    let remoteVersion: string | null = null;
    let merged = local;
    let needsUpload = true;

    if (getRes.ok) {
      remoteVersion = getRes.headers.get('X-Save-Version') || getRes.headers.get('ETag')?.replace(/"/g, '') || loadSaveVersion();
      try {
        const remoteRaw = await getRes.json();
        const remoteStats = normalizeAllStats((remoteRaw as { stats?: unknown })?.stats ?? remoteRaw);
        merged = mergeStats(local, remoteStats);
        if (JSON.stringify(merged) !== JSON.stringify(local)) {
          local = merged;
          saveStats(merged);
          statsUpdatedListeners.forEach((listener) => listener(merged));
        }
        if (JSON.stringify(merged) === JSON.stringify(remoteStats)) {
          needsUpload = false;
        }
      } catch {
        // Corrupt remote save: overwrite with local merged state
      }
    } else if (getRes.status !== 404) {
      return false;
    }

    if (!needsUpload) {
      if (remoteVersion) setSaveVersion(remoteVersion);
      return true;
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (remoteVersion) headers['X-Expected-Version'] = remoteVersion;

    const putRes = await portalFetch(`/v1/saves/${PORTAL_SAVE_SLOT}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), stats: merged }),
    });

    if (!putRes) return false;
    if (putRes.status === 403) {
      updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
      return false;
    }
    if (putRes.status === 409) {
      // Optimistic locking conflict — re-fetch and merge once more.
      continue;
    }
    if (!putRes.ok) return false;

    const nextVersion = putRes.headers.get('X-Save-Version') || putRes.headers.get('ETag')?.replace(/"/g, '') || null;
    if (nextVersion) setSaveVersion(nextVersion);
    return true;
  }

  return false;
}

export async function syncAchievementsToPortal(stats: AllStats): Promise<boolean> {
  if (!loadPortalSession()) return false;

  const items = computeAchievementProgress(stats);
  const synced = loadNumberMap(STORAGE_SYNCED_ACH_KEY);
  let changed = false;
  let hadFailure = false;

  for (const item of items) {
    if (item.progress <= 0) continue;
    if ((synced[item.code] ?? 0) >= item.progress) continue;

    const res = await portalFetch('/v1/achievements/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: item.code, progress: item.progress }),
    });
    if (!res) {
      hadFailure = true;
      break;
    }
    if (res.status === 403) {
      updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
      return false;
    }
    if (res.ok) {
      synced[item.code] = item.progress;
      changed = true;
    } else {
      hadFailure = true;
    }
  }

  if (changed) {
    saveNumberMap(STORAGE_SYNCED_ACH_KEY, synced);
  }
  return !hadFailure;
}

export async function syncLeaderboardsToPortal(stats: AllStats): Promise<boolean> {
  if (!loadPortalSession()) return false;

  const scores = computeLeaderboardScores(stats);
  const synced = loadNumberMap(STORAGE_SYNCED_LB_KEY);
  let changed = false;
  let hadFailure = false;

  for (const entry of scores) {
    const def = LEADERBOARD_DEFINITIONS.find((d) => d.code === entry.code);
    if (!def) continue;
    if (!shouldSubmitLeaderboardScore(synced[entry.code], entry.score, def.sortOrder)) continue;

    const res = await portalFetch(`/v1/leaderboards/${encodeURIComponent(entry.code)}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score: entry.score }),
    });
    if (!res) {
      hadFailure = true;
      break;
    }
    if (res.status === 403) {
      updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
      return false;
    }
    if (res.status === 404) {
      // Leaderboard not created yet in Portal Studio Console; skip quietly.
      continue;
    }
    if (res.ok) {
      synced[entry.code] = entry.score;
      changed = true;
    } else {
      hadFailure = true;
    }
  }

  if (changed) {
    saveNumberMap(STORAGE_SYNCED_LB_KEY, synced);
  }
  return !hadFailure;
}

let activeSyncPromise: Promise<void> | null = null;

export function syncAllToPortal(stats?: AllStats): Promise<void> {
  if (!loadPortalSession()) return Promise.resolve();
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    updateStatus({ sync: 'syncing', lastError: null });
    void refreshPortalProfile();
    const saveOk = await syncCloudSave(stats);
    const latestStats = loadStats();
    const achOk = await syncAchievementsToPortal(latestStats);
    const lbOk = await syncLeaderboardsToPortal(latestStats);

    if (currentStatus.sync === 'needs_reconnect') {
      return;
    }
    if (saveOk && achOk && lbOk) {
      updateStatus({ sync: 'synced', lastSyncedAt: Date.now(), lastError: null });
    } else if (!loadPortalSession()) {
      updateStatus({ sync: 'idle', lastError: null });
    } else {
      updateStatus({ sync: 'error', lastError: 'sync_failed' });
    }
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export interface RemoteAchievement {
  code: string;
  progress: number;
  unlocked_at?: string | null;
}

export async function fetchPortalAchievements(): Promise<{ items: RemoteAchievement[]; ok: boolean }> {
  const res = await portalFetch('/v1/achievements');
  if (!res) return { items: [], ok: false };
  if (res.status === 403) {
    updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
    return { items: [], ok: false };
  }
  if (!res.ok) return { items: [], ok: false };

  try {
    const data = (await res.json()) as { achievements?: RemoteAchievement[] } | RemoteAchievement[];
    const list = Array.isArray(data) ? data : (data.achievements ?? []);
    const synced = loadNumberMap(STORAGE_SYNCED_ACH_KEY);
    for (const item of list) {
      if (typeof item.code === 'string' && typeof item.progress === 'number') {
        synced[item.code] = Math.max(synced[item.code] ?? 0, item.progress);
      }
    }
    saveNumberMap(STORAGE_SYNCED_ACH_KEY, synced);
    return { items: list, ok: true };
  } catch {
    return { items: [], ok: false };
  }
}

export interface LeaderboardEntry {
  rank: number;
  user_id?: string;
  username?: string;
  display_name: string;
  avatar_url?: string;
  score: number;
  is_viewer?: boolean;
  achieved_at?: string;
}

export interface LeaderboardBoard {
  code: string;
  title: string;
  description?: string;
  sort_order: LeaderboardSortOrder;
  score_format: LeaderboardScoreFormat;
  entry_count?: number;
}

export interface LeaderboardResponse {
  board: LeaderboardBoard | null;
  entries: LeaderboardEntry[];
  me: LeaderboardEntry | null;
  page: number;
  pages: number;
  status: 'ok' | 'not_found' | 'needs_reconnect' | 'offline';
}

function normalizeEntry(raw: LeaderboardEntry): LeaderboardEntry {
  return {
    ...raw,
    avatar_url: resolvePortalUrl(raw.avatar_url),
  };
}

export async function fetchPortalLeaderboard(code: LeaderboardCode, page = 1): Promise<LeaderboardResponse> {
  const empty = (status: LeaderboardResponse['status']): LeaderboardResponse => ({
    board: null,
    entries: [],
    me: null,
    page: 1,
    pages: 1,
    status,
  });

  const query = `?page=${Math.max(1, page)}`;
  let res: Response | null = null;

  if (loadPortalSession()) {
    res = await portalFetch(`/v1/leaderboards/${encodeURIComponent(code)}${query}`);
    if (res?.status === 403) {
      updateStatus({ sync: 'needs_reconnect', lastError: 'missing_scope' });
      // Fall back to public leaderboard view so players can still browse rankings.
      res = null;
    }
  }

  if (!res) {
    try {
      res = await fetchWithTimeout(
        `${getPortalApiBaseUrl()}/v1/games/${PORTAL_GAME_SLUG}/leaderboards/${encodeURIComponent(code)}${query}`,
      );
      updateStatus({ connection: res.status >= 500 ? 'degraded' : 'online' });
    } catch {
      updateStatus({
        connection: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'degraded',
      });
      return empty('offline');
    }
  }

  if (res.status === 404) return empty('not_found');
  if (!res.ok) return empty('offline');

  try {
    const data = (await res.json()) as {
      board?: LeaderboardBoard;
      entries?: LeaderboardEntry[];
      me?: LeaderboardEntry | null;
      viewer?: LeaderboardEntry | null;
      page?: number;
      pages?: number;
    };
    const entries = (data.entries ?? []).map(normalizeEntry);
    const meRaw = data.me ?? data.viewer ?? entries.find((e) => e.is_viewer) ?? null;
    return {
      board: data.board ?? null,
      entries,
      me: meRaw ? normalizeEntry(meRaw) : null,
      page: data.page ?? 1,
      pages: data.pages ?? 1,
      status: 'ok',
    };
  } catch {
    return empty('offline');
  }
}
