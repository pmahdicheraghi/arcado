import type { AllStats, GameKey } from './stats';

const DEFAULT_PORTAL_URL = 'https://portal.app.mcheraghi.ir';
const STORAGE_SESSION_KEY = 'arcado-portal-session';
const STORAGE_PKCE_KEY = 'arcado-portal-pkce';
const STORAGE_CLIENT_ID_KEY = 'arcado-portal-client-id';
const STORAGE_SYNCED_ACH_KEY = 'arcado-portal-synced-achievements';
const STORAGE_STATS_KEY = 'side-quest-stats';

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

export function computeAchievementProgress(stats: AllStats): AchievementProgress[] {
  const keys = Object.keys(stats) as GameKey[];
  const totalWins = keys.reduce((sum, k) => sum + (stats[k]?.wins ?? 0), 0);
  const bestStreak = Math.max(0, ...keys.map((k) => stats[k]?.bestStreak ?? 0));
  const hardWins = keys.reduce((sum, k) => sum + (stats[k]?.winsByDifficulty?.hard ?? 0), 0);
  const playedGames = keys.filter((k) => (stats[k]?.played ?? 0) > 0).length;
  const bestReactionMs = stats.reaction?.bestReactionMs;

  const raw: Array<[string, number]> = [
    ['first_win', totalWins >= 1 ? 100 : 0],
    ['win_10', Math.min(100, Math.round((totalWins / 10) * 100))],
    ['streak_3', bestStreak >= 3 ? 100 : Math.min(99, Math.round((bestStreak / 3) * 100))],
    ['streak_5', bestStreak >= 5 ? 100 : Math.min(99, Math.round((bestStreak / 5) * 100))],
    ['hard_win', hardWins >= 1 ? 100 : 0],
    ['all_games_played', keys.length > 0 ? Math.min(100, Math.round((playedGames / keys.length) * 100)) : 0],
    ['reaction_fast', typeof bestReactionMs === 'number' && bestReactionMs > 0 && bestReactionMs <= 250 ? 100 : 0],
  ];

  return raw.map(([code, progress]) => ({
    code,
    progress,
    unlocked: progress >= 100,
  }));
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
      profile: parsed.profile,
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
    scope: 'openid profile achievements:read achievements:write',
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
  const res = await fetch(`${getPortalApiBaseUrl()}/oauth/userinfo`, {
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
    avatarUrl: data.avatar_url || data.picture,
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

  window.history.replaceState({}, '', window.location.pathname);

  if (error) {
    localStorage.removeItem(STORAGE_PKCE_KEY);
    return { session: loadPortalSession(), error: params.get('error_description') || error };
  }

  const rawPkce = localStorage.getItem(STORAGE_PKCE_KEY);
  localStorage.removeItem(STORAGE_PKCE_KEY);
  if (!rawPkce || !code) {
    return { session: loadPortalSession(), error: 'Missing PKCE state' };
  }

  const pkce = JSON.parse(rawPkce) as { codeVerifier: string; state: string; redirectUri: string };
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

  const tokenRes = await fetch(`${getPortalApiBaseUrl()}/oauth/token`, {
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
  return { session };
}

async function refreshSession(session: PortalSession): Promise<PortalSession | null> {
  const clientId = getPortalClientId();
  if (!session.refreshToken || !clientId) {
    savePortalSession(null);
    return null;
  }

  try {
    const res = await fetch(`${getPortalApiBaseUrl()}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: session.refreshToken,
      }),
    });
    if (!res.ok) {
      savePortalSession(null);
      return null;
    }
    const tokens = (await res.json()) as TokenResponse;
    const next: PortalSession = {
      ...session,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? session.refreshToken,
      expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    };
    savePortalSession(next);
    return next;
  } catch {
    return null;
  }
}

async function portalFetch(path: string, init?: RequestInit): Promise<Response | null> {
  let session = loadPortalSession();
  if (!session) return null;

  if (session.expiresAt > 0 && Date.now() > session.expiresAt - 30_000) {
    session = await refreshSession(session);
    if (!session) return null;
  }

  const doFetch = (token: string) =>
    fetch(`${getPortalApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });

  let res = await doFetch(session.accessToken);
  if (res.status === 401 && session.refreshToken) {
    const refreshed = await refreshSession(session);
    if (!refreshed) return null;
    res = await doFetch(refreshed.accessToken);
  }
  return res;
}

export async function logoutPortal(): Promise<void> {
  const session = loadPortalSession();
  const clientId = getPortalClientId();
  savePortalSession(null);
  try {
    localStorage.removeItem(STORAGE_SYNCED_ACH_KEY);
    localStorage.removeItem(STORAGE_STATS_KEY);
  } catch {
    // Ignore
  }

  if (session?.refreshToken && clientId) {
    try {
      await fetch(`${getPortalApiBaseUrl()}/oauth/revoke`, {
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

export async function updatePortalDisplayName(displayName: string): Promise<PortalSession | null> {
  const trimmed = displayName.trim();
  if (!trimmed) return loadPortalSession();

  const res = await portalFetch('/v1/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ display_name: trimmed }),
  });

  if (!res?.ok) return loadPortalSession();

  const session = loadPortalSession();
  if (!session) return null;
  const updated: PortalSession = {
    ...session,
    profile: { ...session.profile, displayName: trimmed },
  };
  savePortalSession(updated);
  return updated;
}

function loadSyncedMap(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SYNCED_ACH_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function saveSyncedMap(map: Record<string, number>): void {
  try {
    localStorage.setItem(STORAGE_SYNCED_ACH_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export async function syncAchievementsToPortal(stats: AllStats): Promise<void> {
  if (!loadPortalSession()) return;

  const items = computeAchievementProgress(stats);
  const synced = loadSyncedMap();
  let changed = false;

  for (const item of items) {
    if (item.progress <= 0) continue;
    if ((synced[item.code] ?? 0) >= item.progress) continue;

    try {
      const res = await portalFetch('/v1/achievements/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: item.code, progress: item.progress }),
      });
      if (res?.ok) {
        synced[item.code] = item.progress;
        changed = true;
      }
    } catch {
      // Will retry on next match
    }
  }

  if (changed) {
    saveSyncedMap(synced);
  }
}

export interface RemoteAchievement {
  code: string;
  progress: number;
  unlocked_at?: string | null;
}

export async function fetchPortalAchievements(): Promise<RemoteAchievement[]> {
  try {
    const res = await portalFetch('/v1/achievements');
    if (!res?.ok) return [];
    const data = (await res.json()) as { achievements?: RemoteAchievement[] } | RemoteAchievement[];
    const list = Array.isArray(data) ? data : (data.achievements ?? []);
    const synced = loadSyncedMap();
    for (const item of list) {
      if (typeof item.code === 'string' && typeof item.progress === 'number') {
        synced[item.code] = Math.max(synced[item.code] ?? 0, item.progress);
      }
    }
    saveSyncedMap(synced);
    return list;
  } catch {
    return [];
  }
}
