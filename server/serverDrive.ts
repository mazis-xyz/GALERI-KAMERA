import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DriveWorkspaceStatus } from '../src/types/gallery';
import { db, getAppSetting, recordActivityLog, setAppSetting, UPLOADS_DIR } from './db';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER_NAME = 'GALERI KAMERA';
const DRIVE_DB_MANIFEST_NAME = 'galerikamera-db.json';
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{5,180}$/;

const VALID_DRIVE_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

interface ServerDriveSession {
  accessToken: string;
  adminEmail: string | null;
  rootFolderId: string | null;
  updatedAt: string;
  expiresAt: number;
}

export interface TwoWaySyncResult {
  foldersPulled: number;
  photosPulled: number;
  foldersPushed: number;
  photosPushed: number;
  itemsTrashed: number;
  updatedItems: number;
  errors: number;
}

// Held strictly in server RAM — never written to disk or returned to clients
let adminDriveSession: ServerDriveSession | null = null;
let twoWaySyncPromise: Promise<TwoWaySyncResult> | null = null;
let refreshTokenPromise: Promise<string | null> | null = null;
let workspaceChangedListener: ((reason: string) => void) | null = null;
let lastPersistentError: string | null = null;
let manuallyDisconnected = false;
let driveEncryptionSecret = '';
let manifestPushTimer: ReturnType<typeof setTimeout> | null = null;
const hydratingKeys = new Map<string, Promise<boolean>>();

export function setDriveEncryptionSecret(secret: string): void {
  driveEncryptionSecret = secret;
}

function getCipherKey(): Buffer {
  const base = driveEncryptionSecret || process.env.SESSION_SECRET || 'GALERI KAMERA-drive-fallback-key';
  return crypto.createHash('sha256').update(`galerikamera-drive-v1:${base}`).digest();
}

function encryptDriveSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

function decryptDriveSecret(payload: string): string | null {
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, encB64] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getCipherKey(),
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(encB64, 'base64url')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

function loadStoredDriveRefreshToken(): string {
  const enc = getAppSetting('drive_refresh_token_enc');
  if (!enc) return '';
  return decryptDriveSecret(enc) || '';
}

export function hasOAuthClientCredentials(): boolean {
  return Boolean(readTrimmedEnv('GOOGLE_OAUTH_CLIENT_ID') && readTrimmedEnv('GOOGLE_OAUTH_CLIENT_SECRET'));
}

function getEffectiveRefreshToken(): string {
  return readTrimmedEnv('GOOGLE_DRIVE_REFRESH_TOKEN') || loadStoredDriveRefreshToken();
}

export function buildServerDriveOAuthUrl(redirectUri: string, state: string): string {
  const clientId = readTrimmedEnv('GOOGLE_OAUTH_CLIENT_ID');
  if (!clientId || !readTrimmedEnv('GOOGLE_OAUTH_CLIENT_SECRET')) {
    throw new Error(
      'GOOGLE_OAUTH_CLIENT_ID dan GOOGLE_OAUTH_CLIENT_SECRET belum dikonfigurasi di server (.env).'
    );
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeServerDriveOAuthCode(
  code: string,
  redirectUri: string
): Promise<DriveWorkspaceStatus> {
  const clientId = readTrimmedEnv('GOOGLE_OAUTH_CLIENT_ID');
  const clientSecret = readTrimmedEnv('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('Kredensial OAuth Google server belum dikonfigurasi.');
  }

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error_description?: string; error?: string };
    throw new Error(errBody.error_description || errBody.error || 'Gagal menukar kode OAuth Google Drive.');
  }

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error('Google OAuth tidak mengembalikan access_token.');
  }
  if (data.refresh_token) {
    setAppSetting('drive_refresh_token_enc', encryptDriveSecret(data.refresh_token));
  }

  const status = await verifyAndInitDriveSession(data.access_token);
  await syncTwoWayWithGoogleDrive({
    actorName: 'OAuth Drive Pusat',
    actorRole: 'admin',
    source: 'web',
    forceLog: true,
  }).catch(() => {});
  return status;
}

class DriveApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function setDriveWorkspaceChangedListener(fn: ((reason: string) => void) | null): void {
  workspaceChangedListener = fn;
}

function notifyWorkspaceChanged(reason: string): void {
  workspaceChangedListener?.(reason);
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isValidDriveId(id: string | null | undefined): id is string {
  return Boolean(id && DRIVE_ID_REGEX.test(id));
}

function matchesMediaMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/gif') {
    return buffer.subarray(0, 4).toString('ascii') === 'GIF8';
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'video/webm') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

function readTrimmedEnv(name: string): string {
  const raw = (process.env[name] || '').trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

function hasPersistentDriveEnv(): boolean {
  return Boolean(hasOAuthClientCredentials() && getEffectiveRefreshToken());
}

async function refreshPersistentDriveTokenIfConfigured(): Promise<string | null> {
  if (manuallyDisconnected) return null;
  if (refreshTokenPromise) return refreshTokenPromise;

  refreshTokenPromise = (async () => {
    const refreshToken = getEffectiveRefreshToken();
    const clientId = readTrimmedEnv('GOOGLE_OAUTH_CLIENT_ID');
    const clientSecret = readTrimmedEnv('GOOGLE_OAUTH_CLIENT_SECRET');
    if (!refreshToken || !clientId || !clientSecret) return null;

    if (refreshToken.startsWith('ya29.')) {
      lastPersistentError =
        'Nilai GOOGLE_DRIVE_REFRESH_TOKEN tampak seperti Access Token (ya29...), bukan Refresh Token (1//...). Tukar menjadi Refresh Token di OAuth Playground atau kosongkan Secret ini dan masuk via Login Google Admin.';
      console.warn('[GALERI KAMERA Drive]', lastPersistentError);
      return null;
    }
    if (refreshToken.startsWith('4/')) {
      lastPersistentError =
        'Nilai GOOGLE_DRIVE_REFRESH_TOKEN tampak seperti Authorization Code (4/...), bukan Refresh Token (1//...). Klik "Exchange authorization code for tokens" di OAuth Playground lalu salin Refresh Token.';
      console.warn('[GALERI KAMERA Drive]', lastPersistentError);
      return null;
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const errPayload = (await res.json().catch(() => ({}))) as {
        error?: string;
        error_description?: string;
      };
      const code = errPayload.error || `HTTP ${res.status}`;
      const desc = errPayload.error_description ? `: ${errPayload.error_description}` : '';
      lastPersistentError =
        code === 'invalid_grant'
          ? 'Refresh Token Google Drive kedaluwarsa, dicabut, atau dibuat dengan Client ID/Secret berbeda (invalid_grant). Anda tetap dapat langsung masuk dengan tombol Login Google Admin di aplikasi, atau perbarui Secret GOOGLE_DRIVE_REFRESH_TOKEN.'
          : `Gagal menyegarkan token Google Drive (${code}${desc}). Periksa GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, dan GOOGLE_DRIVE_REFRESH_TOKEN.`;
      console.warn('[GALERI KAMERA Drive]', lastPersistentError);
      return null;
    }
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      lastPersistentError = 'Respons token Google Drive tidak menyertakan access_token.';
      return null;
    }

    lastPersistentError = null;
    const existingRoot = adminDriveSession?.rootFolderId || getAppSetting('drive_root_folder_id');
    const existingEmail = adminDriveSession?.adminEmail || getAppSetting('drive_admin_email');
    adminDriveSession = {
      accessToken: data.access_token,
      adminEmail: existingEmail,
      rootFolderId: existingRoot,
      updatedAt: new Date().toISOString(),
      expiresAt: Date.now() + Math.max(60, (data.expires_in || 3600) - 90) * 1000,
    };
    return data.access_token;
  })().finally(() => {
    refreshTokenPromise = null;
  });

  return refreshTokenPromise;
}

async function getActiveDriveAccessToken(): Promise<string | null> {
  if (manuallyDisconnected) return null;
  if (adminDriveSession?.accessToken) {
    if (!adminDriveSession.expiresAt || Date.now() < adminDriveSession.expiresAt) {
      return adminDriveSession.accessToken;
    }
    if (hasPersistentDriveEnv()) {
      const refreshed = await refreshPersistentDriveTokenIfConfigured().catch(() => null);
      if (refreshed) return refreshed;
    }
    // Never return a known-expired access token
    adminDriveSession = null;
    return null;
  }
  if (hasPersistentDriveEnv()) {
    return refreshPersistentDriveTokenIfConfigured().catch(() => null);
  }
  return null;
}

export async function initPersistentServerDriveOnBoot(): Promise<void> {
  if (!hasPersistentDriveEnv()) return;
  try {
    const token = await refreshPersistentDriveTokenIfConfigured();
    if (token) {
      await verifyAndInitDriveSession(token);
      await syncTwoWayWithGoogleDrive({ actorName: 'Sistem', actorRole: 'system', source: 'system' });
    }
  } catch (err) {
    lastPersistentError =
      err instanceof Error
        ? err.message
        : 'Gagal menginisialisasi koneksi persisten Google Drive.';
    console.warn('[GALERI KAMERA Drive]', lastPersistentError);
  }
}

async function driveJsonFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(25_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      adminDriveSession = null;
    }
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Google Drive API error (${res.status})`;
    throw new DriveApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

async function checkDriveItemState(
  itemId: string,
  accessToken: string
): Promise<'alive' | 'deleted' | 'unknown'> {
  if (!isValidDriveId(itemId)) return 'unknown';
  try {
    const data = await driveJsonFetch<{ id: string; trashed?: boolean }>(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(itemId)}?fields=id,trashed`,
      accessToken
    );
    return data.trashed ? 'deleted' : 'alive';
  } catch (err) {
    if (err instanceof DriveApiError && err.status === 404) {
      return 'deleted';
    }
    return 'unknown';
  }
}

async function verifyFolderExists(folderId: string, accessToken: string): Promise<boolean> {
  return (await checkDriveItemState(folderId, accessToken)) === 'alive';
}

async function findFolderByName(
  name: string,
  parentId: string | null,
  accessToken: string
): Promise<string | null> {
  const clauses = [
    `name = '${escapeDriveQuery(name)}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
  ];
  if (parentId) {
    clauses.push(`'${escapeDriveQuery(parentId)}' in parents`);
  } else {
    clauses.push(`'root' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const data = await driveJsonFetch<{ files?: Array<{ id: string; name: string }> }>(
    `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name)&pageSize=5`,
    accessToken
  );
  return data.files?.[0]?.id ?? null;
}

async function createDriveFolder(
  name: string,
  parentId: string | null,
  accessToken: string,
  description?: string
): Promise<string> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
    ...(description ? { description } : {}),
  };
  if (parentId) {
    metadata.parents = [parentId];
  }
  const created = await driveJsonFetch<{ id: string }>(`${DRIVE_API_BASE}/files?fields=id`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return created.id;
}

async function ensureRootFolder(accessToken: string): Promise<string> {
  if (adminDriveSession?.rootFolderId) {
    const alive = await verifyFolderExists(adminDriveSession.rootFolderId, accessToken);
    if (alive) return adminDriveSession.rootFolderId;
  }
  const savedRoot = getAppSetting('drive_root_folder_id');
  if (savedRoot && (await verifyFolderExists(savedRoot, accessToken))) {
    if (adminDriveSession) adminDriveSession.rootFolderId = savedRoot;
    return savedRoot;
  }
  const existing = await findFolderByName(ROOT_FOLDER_NAME, null, accessToken);
  const rootId = existing || (await createDriveFolder(ROOT_FOLDER_NAME, null, accessToken));
  if (adminDriveSession) {
    adminDriveSession.rootFolderId = rootId;
  }
  setAppSetting('drive_root_folder_id', rootId);
  return rootId;
}

export function isServerDriveActive(): boolean {
  if (manuallyDisconnected) return false;
  return Boolean(adminDriveSession?.accessToken || (hasPersistentDriveEnv() && !lastPersistentError));
}

export function clearAdminDriveSession(): void {
  adminDriveSession = null;
  manuallyDisconnected = true;
  setAppSetting('drive_refresh_token_enc', null);
}

export function getWorkspaceDriveStatus(): DriveWorkspaceStatus {
  const pendingAlbumsRow = db
    .prepare(
      "SELECT COUNT(*) as count FROM albums WHERE deleted_at IS NULL AND (drive_folder_id IS NULL OR drive_folder_id = '')"
    )
    .get() as { count: number };
  const pendingPhotosRow = db
    .prepare(
      "SELECT COUNT(*) as count FROM photos WHERE deleted_at IS NULL AND storage_type = 'upload' AND (drive_file_id IS NULL OR drive_file_id = '')"
    )
    .get() as { count: number };
  const syncedAlbumsRow = db
    .prepare(
      "SELECT COUNT(*) as count FROM albums WHERE deleted_at IS NULL AND drive_folder_id IS NOT NULL AND drive_folder_id <> ''"
    )
    .get() as { count: number };
  const syncedPhotosRow = db
    .prepare(
      "SELECT COUNT(*) as count FROM photos WHERE deleted_at IS NULL AND drive_file_id IS NOT NULL AND drive_file_id <> ''"
    )
    .get() as { count: number };
  const usersRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };

  const persistentConfigured = hasPersistentDriveEnv();
  return {
    connected: !manuallyDisconnected && Boolean(adminDriveSession?.accessToken || (persistentConfigured && !lastPersistentError)),
    adminEmail: adminDriveSession?.adminEmail ?? getAppSetting('drive_admin_email'),
    rootFolderId: adminDriveSession?.rootFolderId ?? getAppSetting('drive_root_folder_id'),
    updatedAt: adminDriveSession?.updatedAt ?? null,
    lastTwoWaySyncAt: getAppSetting('drive_last_sync_at'),
    lastSyncSummary: getAppSetting('drive_last_sync_summary'),
    persistentAuth: !manuallyDisconnected && persistentConfigured && !lastPersistentError,
    persistentError: persistentConfigured ? lastPersistentError : null,
    oauthReady: hasOAuthClientCredentials(),
    manifestFileId: getAppSetting('drive_manifest_file_id'),
    manifestSyncedAt: getAppSetting('drive_manifest_synced_at'),
    totalSyncedAlbums: syncedAlbumsRow.count,
    totalSyncedPhotos: syncedPhotosRow.count,
    totalWorkspaceUsers: usersRow.count,
    pendingAlbums: pendingAlbumsRow.count,
    pendingPhotos: pendingPhotosRow.count,
  };
}

export async function verifyAndInitDriveSession(
  accessToken: string
): Promise<DriveWorkspaceStatus> {
  const token = accessToken.trim();
  if (!token) {
    throw new Error('Token Google Drive tidak boleh kosong.');
  }

  const tokenRes = await fetch('https://www.googleapis.com/oauth2/v3/tokeninfo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ access_token: token }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenRes.ok) {
    throw new Error('Token Google Drive tidak valid atau kedaluwarsa.');
  }

  const tokenInfo = (await tokenRes.json()) as { scope?: string; email?: string; expires_in?: string };
  const scopes = (tokenInfo.scope || '').split(/\s+/);
  const hasDriveScope =
    scopes.includes('https://www.googleapis.com/auth/drive.file') ||
    scopes.includes('https://www.googleapis.com/auth/drive');
  if (!hasDriveScope) {
    throw new Error('Izin Google Drive (drive.file) belum diberikan.');
  }

  const about = await driveJsonFetch<{ user?: { emailAddress?: string } }>(
    `${DRIVE_API_BASE}/about?fields=user(emailAddress)`,
    token
  );
  const adminEmail = about.user?.emailAddress || tokenInfo.email || null;
  const boundAdminEmail = getAppSetting('admin_google_email');
  if (boundAdminEmail && adminEmail && adminEmail.toLowerCase() !== boundAdminEmail.toLowerCase()) {
    throw new Error(
      `Akun Google Drive (${adminEmail}) tidak cocok dengan akun Google Admin tertaut (${boundAdminEmail}).`
    );
  }
  const existing = await findFolderByName(ROOT_FOLDER_NAME, null, token);
  const rootFolderId = existing || (await createDriveFolder(ROOT_FOLDER_NAME, null, token));
  const expiresSec = Number(tokenInfo.expires_in) || 3500;

  manuallyDisconnected = false;
  adminDriveSession = {
    accessToken: token,
    adminEmail,
    rootFolderId,
    updatedAt: new Date().toISOString(),
    expiresAt: Date.now() + Math.max(60, expiresSec - 60) * 1000,
  };

  lastPersistentError = null;
  if (adminEmail) {
    setAppSetting('drive_admin_email', adminEmail);
  }
  setAppSetting('drive_root_folder_id', rootFolderId);

  return getWorkspaceDriveStatus();
}

export async function ensureAlbumDriveFolderOnServer(
  albumId: string,
  visited = new Set<string>()
): Promise<string | null> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) return null;

  if (visited.has(albumId)) {
    return ensureRootFolder(accessToken);
  }
  visited.add(albumId);

  const album = db
    .prepare('SELECT id, name, description, parent_id, drive_folder_id FROM albums WHERE id = ? AND deleted_at IS NULL')
    .get(albumId) as
    | {
        id: string;
        name: string;
        description: string;
        parent_id: string | null;
        drive_folder_id: string | null;
      }
    | undefined;

  if (!album) {
    return ensureRootFolder(accessToken);
  }

  if (album.drive_folder_id) {
    const alive = await verifyFolderExists(album.drive_folder_id, accessToken);
    if (alive) return album.drive_folder_id;
  }

  const parentDriveId = album.parent_id
    ? (await ensureAlbumDriveFolderOnServer(album.parent_id, visited)) || (await ensureRootFolder(accessToken))
    : await ensureRootFolder(accessToken);

  const existingFolderId = await findFolderByName(album.name, parentDriveId, accessToken);
  const folderId =
    existingFolderId ||
    (await createDriveFolder(album.name, parentDriveId, accessToken, album.description || undefined));

  db.prepare('UPDATE albums SET drive_folder_id = ? WHERE id = ?').run(folderId, album.id);
  return folderId;
}

export async function updateAlbumInAdminDriveOnServer(albumId: string): Promise<void> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) return;

  const album = db
    .prepare('SELECT id, name, description, parent_id, drive_folder_id FROM albums WHERE id = ? AND deleted_at IS NULL')
    .get(albumId) as
    | {
        id: string;
        name: string;
        description: string;
        parent_id: string | null;
        drive_folder_id: string | null;
      }
    | undefined;
  if (!album) return;

  if (!isValidDriveId(album.drive_folder_id)) {
    await ensureAlbumDriveFolderOnServer(album.id);
    return;
  }

  const targetParentDriveId = album.parent_id
    ? (await ensureAlbumDriveFolderOnServer(album.parent_id)) || (await ensureRootFolder(accessToken))
    : await ensureRootFolder(accessToken);

  const meta = await driveJsonFetch<{ parents?: string[] }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(album.drive_folder_id)}?fields=parents`,
    accessToken
  ).catch(() => null);

  const currentParents = meta?.parents || [];
  const query = new URLSearchParams();
  if (!currentParents.includes(targetParentDriveId)) {
    query.set('addParents', targetParentDriveId);
    if (currentParents.length > 0) {
      query.set('removeParents', currentParents.join(','));
    }
  }
  const qs = query.toString() ? `?${query.toString()}` : '';
  await driveJsonFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(album.drive_folder_id)}${qs}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: album.name, description: album.description || '' }),
    }
  );
}

export async function updatePhotoInAdminDriveOnServer(photoId: string): Promise<void> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) return;

  const photo = db
    .prepare('SELECT id, title, caption, album_id, drive_file_id FROM photos WHERE id = ? AND deleted_at IS NULL')
    .get(photoId) as
    | { id: string; title: string; caption: string; album_id: string | null; drive_file_id: string | null }
    | undefined;
  if (!photo || !isValidDriveId(photo.drive_file_id)) return;

  const targetFolderId = photo.album_id
    ? (await ensureAlbumDriveFolderOnServer(photo.album_id)) || (await ensureRootFolder(accessToken))
    : await ensureRootFolder(accessToken);

  const meta = await driveJsonFetch<{ parents?: string[] }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(photo.drive_file_id)}?fields=parents`,
    accessToken
  ).catch(() => null);

  const currentParents = meta?.parents || [];
  const query = new URLSearchParams();
  if (!currentParents.includes(targetFolderId)) {
    query.set('addParents', targetFolderId);
    if (currentParents.length > 0) {
      query.set('removeParents', currentParents.join(','));
    }
  }
  const qs = query.toString() ? `?${query.toString()}` : '';
  await driveJsonFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(photo.drive_file_id)}${qs}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: photo.title, description: photo.caption || '' }),
    }
  );
}

export async function setDriveItemTrashedOnServer(
  driveItemId: string | null | undefined,
  trashed: boolean
): Promise<boolean> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken || !isValidDriveId(driveItemId)) return false;
  try {
    await driveJsonFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(driveItemId)}`, accessToken, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed }),
    });
    return true;
  } catch {
    return false;
  }
}

export async function uploadPhotoToAdminDriveOnServer(
  photoId: string
): Promise<{ driveFileId: string; driveWebUrl: string } | null> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) return null;

  const photo = db
    .prepare(
      `SELECT id, album_id, title, caption, storage_type, storage_key, mime_type, drive_file_id, drive_web_url
       FROM photos
       WHERE id = ? AND deleted_at IS NULL`
    )
    .get(photoId) as
    | {
        id: string;
        album_id: string | null;
        title: string;
        caption: string;
        storage_type: string;
        storage_key: string;
        mime_type: string;
        drive_file_id: string | null;
        drive_web_url: string | null;
      }
    | undefined;

  if (!photo) return null;
  if (photo.drive_file_id && photo.drive_web_url) {
    return { driveFileId: photo.drive_file_id, driveWebUrl: photo.drive_web_url };
  }
  if (photo.storage_type !== 'upload') return null;

  const uploadsRoot = path.resolve(UPLOADS_DIR);
  const safeName = path.basename(photo.storage_key);
  const resolvedPath = path.resolve(uploadsRoot, safeName);
  if (!resolvedPath.startsWith(uploadsRoot + path.sep) || !fs.existsSync(resolvedPath)) {
    return null;
  }

  const folderId = photo.album_id
    ? (await ensureAlbumDriveFolderOnServer(photo.album_id)) || (await ensureRootFolder(accessToken))
    : await ensureRootFolder(accessToken);

  const fileBuffer = await fs.promises.readFile(resolvedPath);
  const mime = (photo.mime_type || 'image/jpeg').toLowerCase();
  const ext = path.extname(safeName) || (mime.includes('mp4') ? '.mp4' : mime.includes('png') ? '.png' : '.jpg');
  const cleanBase = (photo.title || 'media').replace(/[^a-zA-Z0-9\s._-]/g, '').trim() || 'media';
  const fileName = cleanBase.includes('.') ? cleanBase : `${cleanBase}${ext}`;

  const metadata = {
    name: fileName,
    parents: [folderId],
    description: photo.caption || undefined,
  };

  let uploadRes: Response;
  const MULTIPART_MAX_BYTES = 4.5 * 1024 * 1024;
  if (fileBuffer.length > MULTIPART_MAX_BYTES) {
    // Use Google Drive Resumable Upload API for files > 4.5 MB (supports up to 45 MB videos safely)
    const initRes = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mime,
          'X-Upload-Content-Length': String(fileBuffer.length),
        },
        body: JSON.stringify(metadata),
        signal: AbortSignal.timeout(25_000),
      }
    );
    if (!initRes.ok) {
      if (initRes.status === 401) adminDriveSession = null;
      const errBody = await initRes.json().catch(() => ({}));
      throw new Error(
        (errBody as { error?: { message?: string } }).error?.message ||
          `Gagal memulai resumable upload Google Drive (${initRes.status})`
      );
    }
    const uploadSessionUrl = initRes.headers.get('location');
    if (!uploadSessionUrl) {
      throw new Error('Header Location resumable upload Google Drive tidak ditemukan.');
    }
    uploadRes = await fetch(uploadSessionUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mime,
        'Content-Length': String(fileBuffer.length),
      },
      body: fileBuffer,
      signal: AbortSignal.timeout(120_000),
    });
  } else {
    const boundary = `galerikamera_srv_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const multipartBody = Buffer.concat([prefix, fileBuffer, suffix]);

    uploadRes = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
        signal: AbortSignal.timeout(60_000),
      }
    );
  }

  if (!uploadRes.ok) {
    if (uploadRes.status === 401) {
      adminDriveSession = null;
    }
    const errBody = await uploadRes.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Gagal upload ke Google Drive (${uploadRes.status})`;
    throw new Error(msg);
  }

  const created = (await uploadRes.json()) as { id: string; webViewLink?: string };
  const driveWebUrl = created.webViewLink || `https://drive.google.com/file/d/${created.id}/view`;

  db.prepare('UPDATE photos SET drive_file_id = ?, drive_web_url = ? WHERE id = ?').run(
    created.id,
    driveWebUrl,
    photo.id
  );

  return { driveFileId: created.id, driveWebUrl };
}

interface DriveListedFile {
  id: string;
  name: string;
  mimeType: string;
  description?: string;
  webViewLink?: string;
  createdTime?: string;
  imageMediaMetadata?: { width?: number; height?: number };
  videoMediaMetadata?: { width?: number; height?: number };
}

async function listDriveFolderChildren(
  folderId: string,
  accessToken: string
): Promise<DriveListedFile[]> {
  if (!isValidDriveId(folderId)) return [];
  const items: DriveListedFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
      fields:
        'nextPageToken,files(id,name,mimeType,description,webViewLink,createdTime,imageMediaMetadata(width,height),videoMediaMetadata(width,height))',
      pageSize: '100',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await driveJsonFetch<{ nextPageToken?: string; files?: DriveListedFile[] }>(
      `${DRIVE_API_BASE}/files?${params.toString()}`,
      accessToken
    );
    if (data.files) items.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
}

async function pullChangesFromDrive(accessToken: string): Promise<{
  foldersPulled: number;
  photosPulled: number;
  itemsTrashed: number;
  updatedItems: number;
  errors: number;
}> {
  const rootId = await ensureRootFolder(accessToken);

  let foldersPulled = 0;
  let photosPulled = 0;
  let itemsTrashed = 0;
  let updatedItems = 0;
  let errors = 0;

  const seenDriveFolderIds = new Set<string>([rootId]);
  const seenDriveFileIds = new Set<string>();
  const folderQueue: Array<{ driveFolderId: string; localAlbumId: string | null }> = [
    { driveFolderId: rootId, localAlbumId: null },
  ];

  const allLocalAlbums = db
    .prepare('SELECT id, name, parent_id, is_private, drive_folder_id FROM albums WHERE deleted_at IS NULL')
    .all() as Array<{
    id: string;
    name: string;
    parent_id: string | null;
    is_private: number;
    drive_folder_id: string | null;
  }>;

  const activePhotosByDriveId = new Map<
    string,
    { id: string; album_id: string | null; title: string }
  >();
  const activePhotoRows = db
    .prepare("SELECT id, album_id, title, drive_file_id FROM photos WHERE deleted_at IS NULL AND drive_file_id IS NOT NULL AND drive_file_id <> ''")
    .all() as Array<{ id: string; album_id: string | null; title: string; drive_file_id: string }>;
  for (const p of activePhotoRows) {
    activePhotosByDriveId.set(p.drive_file_id, p);
  }

  const trashedPhotoDriveIds = new Set(
    (
      db
        .prepare("SELECT drive_file_id FROM photos WHERE deleted_at IS NOT NULL AND drive_file_id IS NOT NULL")
        .all() as Array<{ drive_file_id: string }>
    ).map((r) => r.drive_file_id)
  );
  const trashedAlbumDriveIds = new Set(
    (
      db
        .prepare("SELECT drive_folder_id FROM albums WHERE deleted_at IS NOT NULL AND drive_folder_id IS NOT NULL")
        .all() as Array<{ drive_folder_id: string }>
    ).map((r) => r.drive_folder_id)
  );

  const visitedFolders = new Set<string>();

  while (folderQueue.length > 0) {
    const current = folderQueue.shift()!;
    if (visitedFolders.has(current.driveFolderId)) continue;
    visitedFolders.add(current.driveFolderId);

    const children = await listDriveFolderChildren(current.driveFolderId, accessToken);
    for (const item of children) {
      if (!isValidDriveId(item.id)) continue;

      if (item.mimeType === 'application/vnd.google-apps.folder') {
        seenDriveFolderIds.add(item.id);
        if (trashedAlbumDriveIds.has(item.id)) {
          continue;
        }

        let matched =
          allLocalAlbums.find((a) => a.drive_folder_id === item.id) ||
          allLocalAlbums.find(
            (a) =>
              !a.drive_folder_id &&
              a.parent_id === current.localAlbumId &&
              a.name.trim().toLowerCase() === item.name.trim().toLowerCase()
          );

        if (!matched) {
          const newId = `alb-${crypto.randomUUID().slice(0, 8)}`;
          const now = item.createdTime && !Number.isNaN(Date.parse(item.createdTime))
            ? new Date(item.createdTime).toISOString()
            : new Date().toISOString();
          db.prepare(
            `INSERT INTO albums (id, name, description, parent_id, is_private, access_code_hash, created_by, drive_folder_id, created_at)
             VALUES (?, ?, ?, ?, 0, NULL, 'drive-sync', ?, ?)`
          ).run(newId, item.name.slice(0, 80), (item.description || '').slice(0, 300), current.localAlbumId, item.id, now);
          matched = {
            id: newId,
            name: item.name,
            parent_id: current.localAlbumId,
            is_private: 0,
            drive_folder_id: item.id,
          };
          allLocalAlbums.push(matched);
          foldersPulled++;
          recordActivityLog({
            actorName: 'Google Drive Sync',
            actorRole: 'system',
            action: 'album_created',
            entityType: 'album',
            entityId: newId,
            entityName: item.name,
            details: 'Folder album baru disinkronkan dari Google Drive',
            source: 'drive',
          });
        } else {
          let dirty = false;
          if (!matched.drive_folder_id) {
            matched.drive_folder_id = item.id;
            dirty = true;
          }
          if (matched.name !== item.name || matched.parent_id !== current.localAlbumId) {
            matched.name = item.name.slice(0, 80);
            matched.parent_id = current.localAlbumId;
            dirty = true;
            updatedItems++;
          }
          if (dirty) {
            db.prepare('UPDATE albums SET name = ?, parent_id = ?, drive_folder_id = ? WHERE id = ?').run(
              matched.name,
              matched.parent_id,
              matched.drive_folder_id,
              matched.id
            );
          }
        }

        folderQueue.push({ driveFolderId: item.id, localAlbumId: matched.id });
      } else {
        const normalizedMime = (item.mimeType || '').toLowerCase();
        const ext = VALID_DRIVE_MIME_EXT[normalizedMime];
        if (!ext) continue;

        seenDriveFileIds.add(item.id);
        if (trashedPhotoDriveIds.has(item.id)) {
          continue;
        }

        const existingPhoto = activePhotosByDriveId.get(item.id);
        if (existingPhoto) {
          const cleanName =
            item.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || existingPhoto.title;
          if (existingPhoto.album_id !== current.localAlbumId) {
            db.prepare('UPDATE photos SET album_id = ? WHERE id = ?').run(
              current.localAlbumId,
              existingPhoto.id
            );
            updatedItems++;
          } else if (existingPhoto.title !== cleanName && existingPhoto.title === item.name) {
            db.prepare('UPDATE photos SET title = ? WHERE id = ?').run(cleanName, existingPhoto.id);
          }
          continue;
        }

        // Download new media from Google Drive into local storage with streaming size cap
        try {
          const isVideo = normalizedMime.startsWith('video/');
          const maxSize = isVideo ? 45 * 1024 * 1024 : 15 * 1024 * 1024;
          const mediaRes = await fetch(
            `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}?alt=media`,
            {
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(60_000),
            }
          );
          if (!mediaRes.ok) {
            errors++;
            continue;
          }
          const declaredLen = Number(mediaRes.headers.get('content-length') || '0');
          if (declaredLen > maxSize) {
            void mediaRes.body?.cancel().catch(() => {});
            continue;
          }
          const chunks: Buffer[] = [];
          let receivedBytes = 0;
          let oversized = false;
          if (mediaRes.body) {
            const reader = mediaRes.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                receivedBytes += value.byteLength;
                if (receivedBytes > maxSize) {
                  oversized = true;
                  await reader.cancel().catch(() => {});
                  break;
                }
                chunks.push(Buffer.from(value));
              }
            }
          }
          if (oversized || receivedBytes === 0) {
            continue;
          }
          const buf = Buffer.concat(chunks, receivedBytes);
          if (!matchesMediaMagicBytes(buf, normalizedMime)) {
            continue;
          }

          const storageKey = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
          const uploadsRoot = path.resolve(UPLOADS_DIR);
          const destPath = path.resolve(uploadsRoot, storageKey);
          if (!destPath.startsWith(uploadsRoot + path.sep)) {
            continue;
          }
          await fs.promises.writeFile(destPath, buf);

          const photoId = `pho-${crypto.randomUUID().slice(0, 8)}`;
          const baseTitle =
            item.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || item.name;
          const now = new Date().toISOString();
          const takenAt =
            item.createdTime && !Number.isNaN(Date.parse(item.createdTime))
              ? new Date(item.createdTime).toISOString()
              : now;
          const width =
            item.imageMediaMetadata?.width || item.videoMediaMetadata?.width || 1200;
          const height =
            item.imageMediaMetadata?.height || item.videoMediaMetadata?.height || 900;
          const webUrl = item.webViewLink || `https://drive.google.com/file/d/${item.id}/view`;

          db.prepare(
            `INSERT INTO photos (
               id, album_id, title, caption, storage_type, storage_key, thumb_key,
               media_type, mime_type, file_size, width, height, is_favorite,
               drive_file_id, drive_web_url, uploaded_by, taken_at, created_at
             ) VALUES (?, ?, ?, ?, 'upload', ?, NULL, ?, ?, ?, ?, ?, 0, ?, ?, 'drive-sync', ?, ?)`
          ).run(
            photoId,
            current.localAlbumId,
            baseTitle.slice(0, 120),
            (item.description || '').slice(0, 400),
            storageKey,
            isVideo ? 'video' : 'image',
            normalizedMime,
            buf.length,
            width,
            height,
            item.id,
            webUrl,
            takenAt,
            now
          );

          activePhotosByDriveId.set(item.id, {
            id: photoId,
            album_id: current.localAlbumId,
            title: baseTitle,
          });
          photosPulled++;
          recordActivityLog({
            actorName: 'Google Drive Sync',
            actorRole: 'system',
            action: 'photo_uploaded',
            entityType: 'photo',
            entityId: photoId,
            entityName: baseTitle,
            details: 'Media baru diimpor otomatis dari Google Drive',
            source: 'drive',
          });
        } catch {
          errors++;
        }
      }
    }
  }

  // Reconcile items ONLY when Drive explicitly confirms deleted/trashed (never on transient errors)
  const nowIso = new Date().toISOString();
  for (const alb of allLocalAlbums) {
    if (alb.drive_folder_id && !seenDriveFolderIds.has(alb.drive_folder_id)) {
      const state = await checkDriveItemState(alb.drive_folder_id, accessToken);
      if (state === 'deleted') {
        db.prepare('UPDATE albums SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(
          nowIso,
          alb.id
        );
        if (alb.is_private === 1) {
          // Never expose private album photos to public root on Drive deletion
          db.prepare('UPDATE photos SET deleted_at = ? WHERE album_id = ? AND deleted_at IS NULL').run(
            nowIso,
            alb.id
          );
          db.prepare('UPDATE albums SET deleted_at = ? WHERE parent_id = ? AND deleted_at IS NULL').run(
            nowIso,
            alb.id
          );
        } else {
          db.prepare('UPDATE albums SET parent_id = ? WHERE parent_id = ? AND deleted_at IS NULL').run(
            alb.parent_id,
            alb.id
          );
          db.prepare('UPDATE photos SET album_id = NULL WHERE album_id = ? AND deleted_at IS NULL').run(
            alb.id
          );
        }
        itemsTrashed++;
        recordActivityLog({
          actorName: 'Google Drive Sync',
          actorRole: 'system',
          action: 'album_deleted',
          entityType: 'album',
          entityId: alb.id,
          entityName: alb.name,
          details: 'Album dihapus di Google Drive dan disinkronkan ke Tempat Sampah',
          source: 'drive',
        });
      }
    }
  }

  for (const [driveId, pho] of activePhotosByDriveId.entries()) {
    if (!seenDriveFileIds.has(driveId)) {
      const state = await checkDriveItemState(driveId, accessToken);
      if (state === 'deleted') {
        db.prepare('UPDATE photos SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(
          nowIso,
          pho.id
        );
        itemsTrashed++;
        recordActivityLog({
          actorName: 'Google Drive Sync',
          actorRole: 'system',
          action: 'photo_deleted',
          entityType: 'photo',
          entityId: pho.id,
          entityName: pho.title,
          details: 'Media dihapus di Google Drive dan disinkronkan ke Tempat Sampah',
          source: 'drive',
        });
      }
    }
  }

  return { foldersPulled, photosPulled, itemsTrashed, updatedItems, errors };
}

export async function syncPendingWorkspaceItemsToAdminDrive(): Promise<{
  foldersSynced: number;
  photosSynced: number;
  errors: number;
}> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) {
    return { foldersSynced: 0, photosSynced: 0, errors: 0 };
  }

  let foldersSynced = 0;
  let photosSynced = 0;
  let errors = 0;

  const pendingAlbums = db
    .prepare(
      "SELECT id FROM albums WHERE deleted_at IS NULL AND (drive_folder_id IS NULL OR drive_folder_id = '') ORDER BY created_at ASC"
    )
    .all() as Array<{ id: string }>;

  for (const alb of pendingAlbums) {
    try {
      const folderId = await ensureAlbumDriveFolderOnServer(alb.id);
      if (folderId) foldersSynced++;
    } catch {
      errors++;
    }
  }

  const pendingPhotos = db
    .prepare(
      "SELECT id FROM photos WHERE deleted_at IS NULL AND storage_type = 'upload' AND (drive_file_id IS NULL OR drive_file_id = '') ORDER BY created_at ASC LIMIT 50"
    )
    .all() as Array<{ id: string }>;

  for (const pho of pendingPhotos) {
    try {
      const synced = await uploadPhotoToAdminDriveOnServer(pho.id);
      if (synced) photosSynced++;
    } catch {
      errors++;
    }
  }

  return { foldersSynced, photosSynced, errors };
}

export async function syncTwoWayWithGoogleDrive(actor?: {
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  source?: 'web' | 'drive' | 'system';
  forceLog?: boolean;
}): Promise<TwoWaySyncResult> {
  const accessToken = await getActiveDriveAccessToken();
  if (!accessToken) {
    return {
      foldersPulled: 0,
      photosPulled: 0,
      foldersPushed: 0,
      photosPushed: 0,
      itemsTrashed: 0,
      updatedItems: 0,
      errors: 0,
    };
  }
  if (twoWaySyncPromise) {
    return twoWaySyncPromise;
  }

  twoWaySyncPromise = (async () => {
    const result: TwoWaySyncResult = {
      foldersPulled: 0,
      photosPulled: 0,
      foldersPushed: 0,
      photosPushed: 0,
      itemsTrashed: 0,
      updatedItems: 0,
      errors: 0,
    };

    try {
      // 1. Pull unified workspace metadata manifest (galerikamera-db.json) from Google Drive first
      await pullManifestFromDrive(accessToken).catch(() => {});

      const pulled = await pullChangesFromDrive(accessToken);
      result.foldersPulled = pulled.foldersPulled;
      result.photosPulled = pulled.photosPulled;
      result.itemsTrashed = pulled.itemsTrashed;
      result.updatedItems = pulled.updatedItems;
      result.errors += pulled.errors;

      const pushed = await syncPendingWorkspaceItemsToAdminDrive();
      result.foldersPushed = pushed.foldersSynced;
      result.photosPushed = pushed.photosSynced;
      result.errors += pushed.errors;

      // 2. Push latest unified workspace database manifest back to Google Drive
      await pushManifestToDrive(accessToken).catch(() => {});

      const nowIso = new Date().toISOString();
      const summary = `Tarik: ${result.foldersPulled} album, ${result.photosPulled} media · Kirim: ${result.foldersPushed} album, ${result.photosPushed} media`;
      setAppSetting('drive_last_sync_at', nowIso);
      setAppSetting('drive_last_sync_summary', summary);

      const totalChanges =
        result.foldersPulled +
        result.photosPulled +
        result.foldersPushed +
        result.photosPushed +
        result.itemsTrashed +
        result.updatedItems;

      if (totalChanges > 0 || actor?.forceLog) {
        recordActivityLog({
          actorId: actor?.actorId ?? null,
          actorName: actor?.actorName ?? 'Sistem',
          actorRole: actor?.actorRole ?? 'system',
          action: 'drive_two_way_sync',
          entityType: 'drive',
          entityName: 'Google Drive Workspace',
          details: summary,
          source: actor?.source ?? 'drive',
        });
      }

      if (totalChanges > 0) {
        notifyWorkspaceChanged('drive:two-way-sync');
      }
    } finally {
      twoWaySyncPromise = null;
    }

    return result;
  })();

  return twoWaySyncPromise;
}

// --- UNIFIED MASTER DATABASE MANIFEST (GALERI KAMERA/galerikamera-db.json) & ON-DEMAND MEDIA HYDRATION ---

interface DriveDatabaseManifest {
  version: 1;
  app: 'GALERI KAMERA';
  updatedAt: string;
  settings: {
    allowMemberUploads: boolean;
    requireAuthToView: boolean;
  };
  albums: Array<{
    id: string;
    name: string;
    description: string;
    parentId: string | null;
    isPrivate: boolean;
    accessCodeHash: string | null;
    coverPhotoId: string | null;
    createdBy: string | null;
    driveFolderId: string | null;
    deletedAt: string | null;
    createdAt: string;
  }>;
  photos: Array<{
    id: string;
    albumId: string | null;
    title: string;
    caption: string;
    storageKey: string;
    mediaType: string;
    mimeType: string;
    fileSize: number;
    width: number;
    height: number;
    isFavorite: boolean;
    driveFileId: string | null;
    driveWebUrl: string | null;
    exifJson: string | null;
    uploadedBy: string | null;
    deletedAt: string | null;
    takenAt: string;
    createdAt: string;
  }>;
  userFavorites: Array<{ userId: string; photoId: string }>;
}

export function buildWorkspaceManifestSnapshot(): DriveDatabaseManifest {
  const albums = db
    .prepare(
      `SELECT id, name, description, parent_id, is_private, access_code_hash, cover_photo_id,
              created_by, drive_folder_id, deleted_at, created_at
       FROM albums ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    parent_id: string | null;
    is_private: number;
    access_code_hash: string | null;
    cover_photo_id: string | null;
    created_by: string | null;
    drive_folder_id: string | null;
    deleted_at: string | null;
    created_at: string;
  }>;

  const photos = db
    .prepare(
      `SELECT id, album_id, title, caption, storage_key, media_type, mime_type, file_size,
              width, height, is_favorite, drive_file_id, drive_web_url, exif_json, uploaded_by,
              deleted_at, taken_at, created_at
       FROM photos WHERE storage_type = 'upload' ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    album_id: string | null;
    title: string;
    caption: string;
    storage_key: string;
    media_type: string;
    mime_type: string;
    file_size: number;
    width: number;
    height: number;
    is_favorite: number;
    drive_file_id: string | null;
    drive_web_url: string | null;
    exif_json: string | null;
    uploaded_by: string | null;
    deleted_at: string | null;
    taken_at: string;
    created_at: string;
  }>;

  const favs = db
    .prepare('SELECT user_id, photo_id FROM user_favorites')
    .all() as Array<{ user_id: string; photo_id: string }>;

  return {
    version: 1,
    app: 'GALERI KAMERA',
    updatedAt: new Date().toISOString(),
    settings: {
      allowMemberUploads: getAppSetting('allow_member_uploads') !== '0',
      requireAuthToView: getAppSetting('require_auth_to_view') === '1',
    },
    albums: albums.map((a) => ({
      id: a.id,
      name: a.name,
      description: a.description,
      parentId: a.parent_id,
      isPrivate: a.is_private === 1,
      accessCodeHash: a.access_code_hash,
      coverPhotoId: a.cover_photo_id,
      createdBy: a.created_by,
      driveFolderId: a.drive_folder_id,
      deletedAt: a.deleted_at,
      createdAt: a.created_at,
    })),
    photos: photos.map((p) => ({
      id: p.id,
      albumId: p.album_id,
      title: p.title,
      caption: p.caption,
      storageKey: p.storage_key,
      mediaType: p.media_type || 'image',
      mimeType: p.mime_type || 'image/jpeg',
      fileSize: Number(p.file_size) || 0,
      width: p.width || 1200,
      height: p.height || 900,
      isFavorite: p.is_favorite === 1,
      driveFileId: p.drive_file_id,
      driveWebUrl: p.drive_web_url,
      exifJson: p.exif_json,
      uploadedBy: p.uploaded_by,
      deletedAt: p.deleted_at,
      takenAt: p.taken_at,
      createdAt: p.created_at,
    })),
    userFavorites: favs.map((f) => ({ userId: f.user_id, photoId: f.photo_id })),
  };
}

export function mergeWorkspaceManifestSnapshot(manifest: DriveDatabaseManifest): {
  albumsMerged: number;
  photosMerged: number;
} {
  if (!manifest || manifest.app !== 'GALERI KAMERA' || !Array.isArray(manifest.albums) || !Array.isArray(manifest.photos)) {
    return { albumsMerged: 0, photosMerged: 0 };
  }

  let albumsMerged = 0;
  let photosMerged = 0;

  const mergeTx = db.transaction(() => {
    // 1. Insert albums topologically (roots first, then children) so foreign key parent_id stays valid
    const pending = [...manifest.albums];
    const existingAlbumIds = new Set(
      (db.prepare('SELECT id FROM albums').all() as Array<{ id: string }>).map((r) => r.id)
    );

    let progress = true;
    while (pending.length > 0 && progress) {
      progress = false;
      for (let i = pending.length - 1; i >= 0; i--) {
        const a = pending[i];
        if (a.parentId && !existingAlbumIds.has(a.parentId)) continue;
        pending.splice(i, 1);
        progress = true;

        const existing = db.prepare('SELECT id FROM albums WHERE id = ?').get(a.id) as { id: string } | undefined;
        if (!existing) {
          db.prepare(
            `INSERT INTO albums (
               id, name, description, parent_id, is_private, access_code_hash, cover_photo_id,
               created_by, drive_folder_id, deleted_at, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            a.id,
            a.name.slice(0, 80),
            (a.description || '').slice(0, 300),
            a.parentId,
            a.isPrivate ? 1 : 0,
            a.accessCodeHash ?? null,
            a.coverPhotoId ?? null,
            a.createdBy ?? null,
            a.driveFolderId ?? null,
            a.deletedAt ?? null,
            a.createdAt || new Date().toISOString()
          );
          existingAlbumIds.add(a.id);
          albumsMerged++;
        } else {
          // Enrich missing metadata fields without clobbering newer local edits
          db.prepare(
            `UPDATE albums
             SET description = CASE WHEN description = '' THEN ? ELSE description END,
                 cover_photo_id = COALESCE(cover_photo_id, ?),
                 created_by = COALESCE(created_by, ?),
                 drive_folder_id = COALESCE(drive_folder_id, ?),
                 is_private = CASE WHEN is_private = 0 AND ? = 1 THEN 1 ELSE is_private END,
                 access_code_hash = COALESCE(access_code_hash, ?)
             WHERE id = ?`
          ).run(
            (a.description || '').slice(0, 300),
            a.coverPhotoId ?? null,
            a.createdBy ?? null,
            a.driveFolderId ?? null,
            a.isPrivate ? 1 : 0,
            a.accessCodeHash ?? null,
            a.id
          );
        }
      }
    }

    // 2. Merge photos (by id or drive_file_id) so metadata (caption, EXIF, uploader, albumId) survives restarts
    for (const p of manifest.photos) {
      const safeKey = path.basename(p.storageKey || '');
      if (!safeKey || safeKey === '.' || safeKey === '..') continue;

      const byId = db.prepare('SELECT id FROM photos WHERE id = ?').get(p.id) as { id: string } | undefined;
      const byDrive =
        !byId && p.driveFileId
          ? (db.prepare('SELECT id FROM photos WHERE drive_file_id = ?').get(p.driveFileId) as { id: string } | undefined)
          : undefined;
      const targetId = byId?.id || byDrive?.id;

      const validAlbumId = p.albumId && existingAlbumIds.has(p.albumId) ? p.albumId : null;

      if (!targetId) {
        if (!p.driveFileId) continue; // Only hydrate photos that actually exist in Google Drive
        db.prepare(
          `INSERT INTO photos (
             id, album_id, title, caption, storage_type, storage_key, thumb_key,
             media_type, mime_type, file_size, width, height, is_favorite,
             drive_file_id, drive_web_url, exif_json, uploaded_by, deleted_at, taken_at, created_at
           ) VALUES (?, ?, ?, ?, 'upload', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          p.id,
          validAlbumId,
          p.title.slice(0, 120),
          (p.caption || '').slice(0, 400),
          safeKey,
          p.mediaType === 'video' ? 'video' : 'image',
          p.mimeType || 'image/jpeg',
          Number(p.fileSize) || 0,
          p.width || 1200,
          p.height || 900,
          p.isFavorite ? 1 : 0,
          p.driveFileId,
          p.driveWebUrl ?? `https://drive.google.com/file/d/${p.driveFileId}/view`,
          p.exifJson ?? null,
          p.uploadedBy ?? null,
          p.deletedAt ?? null,
          p.takenAt || p.createdAt || new Date().toISOString(),
          p.createdAt || new Date().toISOString()
        );
        photosMerged++;
      } else {
        db.prepare(
          `UPDATE photos
           SET caption = CASE WHEN caption = '' THEN ? ELSE caption END,
               exif_json = COALESCE(exif_json, ?),
               uploaded_by = CASE WHEN uploaded_by IS NULL OR uploaded_by = 'drive-sync' THEN COALESCE(?, uploaded_by) ELSE uploaded_by END,
               drive_file_id = COALESCE(drive_file_id, ?),
               drive_web_url = COALESCE(drive_web_url, ?)
           WHERE id = ?`
        ).run(
          (p.caption || '').slice(0, 400),
          p.exifJson ?? null,
          p.uploadedBy ?? null,
          p.driveFileId ?? null,
          p.driveWebUrl ?? null,
          targetId
        );
      }
    }
  });

  mergeTx();
  return { albumsMerged, photosMerged };
}

async function findManifestFileId(rootId: string, accessToken: string): Promise<string | null> {
  const cached = getAppSetting('drive_manifest_file_id');
  if (cached && (await checkDriveItemState(cached, accessToken)) === 'alive') {
    return cached;
  }
  const q = encodeURIComponent(
    `name = '${escapeDriveQuery(DRIVE_DB_MANIFEST_NAME)}' and '${escapeDriveQuery(rootId)}' in parents and trashed = false`
  );
  const data = await driveJsonFetch<{ files?: Array<{ id: string }> }>(
    `${DRIVE_API_BASE}/files?q=${q}&fields=files(id)&pageSize=3`,
    accessToken
  );
  const id = data.files?.[0]?.id ?? null;
  if (id) setAppSetting('drive_manifest_file_id', id);
  return id;
}

async function pullManifestFromDrive(accessToken: string): Promise<void> {
  const rootId = await ensureRootFolder(accessToken);
  const manifestId = await findManifestFileId(rootId, accessToken);
  if (!manifestId) return;

  const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(manifestId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) return;
  const manifest = (await res.json().catch(() => null)) as DriveDatabaseManifest | null;
  if (!manifest) return;
  const { albumsMerged, photosMerged } = mergeWorkspaceManifestSnapshot(manifest);
  if (albumsMerged > 0 || photosMerged > 0) {
    setAppSetting('drive_manifest_synced_at', new Date().toISOString());
    notifyWorkspaceChanged('drive:manifest-pulled');
  }
}

export async function pushManifestToDrive(explicitToken?: string): Promise<string | null> {
  const accessToken = explicitToken || (await getActiveDriveAccessToken());
  if (!accessToken) return null;

  const rootId = await ensureRootFolder(accessToken);
  const manifest = buildWorkspaceManifestSnapshot();
  const jsonText = JSON.stringify(manifest, null, 2);
  const existingId = await findManifestFileId(rootId, accessToken);

  if (existingId) {
    const res = await fetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingId)}?uploadType=media&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: jsonText,
        signal: AbortSignal.timeout(25_000),
      }
    );
    if (res.ok) {
      setAppSetting('drive_manifest_synced_at', new Date().toISOString());
      return existingId;
    }
  }

  const boundary = `galerikamera_db_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metadata = {
    name: DRIVE_DB_MANIFEST_NAME,
    parents: [rootId],
    mimeType: 'application/json',
    description: 'Database metadata terpadu multi-pengguna GALERI KAMERA',
  };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}` +
    `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${jsonText}` +
    `\r\n--${boundary}--`;

  const createRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(25_000),
    }
  );
  if (!createRes.ok) return null;
  const created = (await createRes.json()) as { id: string };
  setAppSetting('drive_manifest_file_id', created.id);
  setAppSetting('drive_manifest_synced_at', new Date().toISOString());
  return created.id;
}

export function scheduleDriveManifestPush(): void {
  if (!isServerDriveActive()) return;
  if (manifestPushTimer) {
    clearTimeout(manifestPushTimer);
  }
  manifestPushTimer = setTimeout(() => {
    manifestPushTimer = null;
    void pushManifestToDrive().catch(() => {});
  }, 2000);
  manifestPushTimer.unref?.();
}

export async function hydrateStorageKeyFromDrive(storageKey: string): Promise<boolean> {
  const safeFile = path.basename(storageKey);
  if (!safeFile || safeFile === '.' || safeFile === '..') return false;

  const uploadsRoot = path.resolve(UPLOADS_DIR);
  const destPath = path.resolve(uploadsRoot, safeFile);
  if (!destPath.startsWith(uploadsRoot + path.sep)) return false;
  if (fs.existsSync(destPath)) return true;

  const existingJob = hydratingKeys.get(safeFile);
  if (existingJob) return existingJob;

  const job = (async () => {
    const accessToken = await getActiveDriveAccessToken();
    if (!accessToken) return false;

    const row = db
      .prepare('SELECT drive_file_id, mime_type FROM photos WHERE storage_key = ? OR thumb_key = ? LIMIT 1')
      .get(safeFile, safeFile) as { drive_file_id: string | null; mime_type: string | null } | undefined;
    if (!row?.drive_file_id || !isValidDriveId(row.drive_file_id)) return false;

    const mime = (row.mime_type || 'image/jpeg').toLowerCase();
    const maxSize = mime.startsWith('video/') ? 45 * 1024 * 1024 : 15 * 1024 * 1024;
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(row.drive_file_id)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(60_000),
      }
    );
    if (!res.ok || !res.body) return false;

    const declared = Number(res.headers.get('content-length') || '0');
    if (declared > maxSize) {
      void res.body.cancel().catch(() => {});
      return false;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxSize) {
          await reader.cancel().catch(() => {});
          return false;
        }
        chunks.push(Buffer.from(value));
      }
    }
    if (total === 0) return false;

    await fs.promises.writeFile(destPath, Buffer.concat(chunks, total));
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      hydratingKeys.delete(safeFile);
    });

  hydratingKeys.set(safeFile, job);
  return job;
}
