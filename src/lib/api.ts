import type {
  ActivityCategory,
  ActivityLogItem,
  AlbumItem,
  AuthUser,
  BreadcrumbItem,
  DriveWorkspaceStatus,
  ExifMetadata,
  MediaTypeFilter,
  PasswordResetRequestItem,
  PhotoItem,
  PhotoSortOption,
  ResolvedShareView,
  SessionStateResponse,
  ShareAssignedRole,
  ShareExpiryOption,
  ShareInviteInfo,
  ShareLinkItem,
  ShareMode,
  SyncStatusFilter,
  TrashSummary,
  UserRole,
  WorkspaceUserSummary,
} from '../types/gallery';
import type { browserBackend as BrowserBackendType } from './browserBackend';

let browserBackendLoader: Promise<typeof BrowserBackendType> | null = null;
function getBrowserBackend(): Promise<typeof BrowserBackendType> {
  if (!browserBackendLoader) {
    browserBackendLoader = import('./browserBackend').then((m) => m.browserBackend);
  }
  return browserBackendLoader;
}

const browserBackend = new Proxy({} as typeof BrowserBackendType, {
  get(_target, prop: string | symbol) {
    return async (...args: unknown[]) => {
      const mod = await getBrowserBackend();
      const fn = (mod as Record<string | symbol, unknown>)[prop];
      if (typeof fn !== 'function') {
        throw new Error(`Browser backend method "${String(prop)}" not found`);
      }
      return (fn as (...a: unknown[]) => unknown)(...args);
    };
  },
});

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

let backendProbePromise: Promise<boolean> | null = null;
let detectedBackendMode: 'unknown' | 'node' | 'browser' = 'unknown';

class BackendUnavailableError extends Error {
  constructor() {
    super('Backend API is not available');
    this.name = 'BackendUnavailableError';
  }
}

export function getBackendMode(): 'unknown' | 'node' | 'browser' {
  return detectedBackendMode;
}

export function resetBackendProbe(): void {
  backendProbePromise = null;
  detectedBackendMode = 'unknown';
}

export async function isNodeBackendAvailable(): Promise<boolean> {
  if (!backendProbePromise) {
    backendProbePromise = fetch(apiUrl('/api/health'), {
      credentials: API_BASE ? 'include' : 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) {
          detectedBackendMode = 'browser';
          return false;
        }
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          detectedBackendMode = 'browser';
          return false;
        }
        const body = await res.json().catch(() => null);
        const ok = Boolean(body && body.status === 'ok');
        detectedBackendMode = ok ? 'node' : 'browser';
        return ok;
      })
      .catch(() => {
        // If browser is offline during initial probe, allow retrying next time
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          backendProbePromise = null;
        }
        detectedBackendMode = 'browser';
        return false;
      });
  }
  return backendProbePromise;
}

async function withFallback<T>(
  nodeCall: () => Promise<T>,
  browserCall: () => Promise<T>
): Promise<T> {
  if (!(await isNodeBackendAvailable())) {
    return browserCall();
  }
  try {
    return await nodeCall();
  } catch (err) {
    // Once Node backend is confirmed online, never silently split-brain writes into local IndexedDB on transient network/5xx errors
    if (detectedBackendMode === 'node') {
      if (err instanceof BackendUnavailableError || err instanceof TypeError) {
        throw new Error('Koneksi ke server GALERI KAMERA terputus sementara. Periksa jaringan lalu coba lagi.');
      }
      throw err;
    }
    if (err instanceof BackendUnavailableError || err instanceof TypeError) {
      backendProbePromise = Promise.resolve(false);
      detectedBackendMode = 'browser';
      return browserCall();
    }
    throw err;
  }
}

function apiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

export function getWorkspaceEventsUrl(): string {
  return apiUrl('/api/events');
}

function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (!API_BASE) return url;
  return url.startsWith('/api/') ? `${API_BASE}${url}` : url;
}

function normalizePhotoUrls(photo: PhotoItem): PhotoItem {
  if (!API_BASE) return photo;
  return {
    ...photo,
    url: resolveMediaUrl(photo.url),
    thumbUrl: resolveMediaUrl(photo.thumbUrl),
    downloadUrl: resolveMediaUrl(photo.downloadUrl),
  };
}

function normalizeAlbumUrls(album: AlbumItem): AlbumItem {
  if (!API_BASE || !album.coverUrl) return album;
  return {
    ...album,
    coverUrl: resolveMediaUrl(album.coverUrl),
  };
}

export interface AuthContextHeaders {
  adminToken?: string | null;
  userToken?: string | null;
  albumTokens?: Record<string, string>;
}

function buildHeaders(auth?: AuthContextHeaders, isJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'GALERI KAMERA',
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth?.adminToken) {
    headers['Authorization'] = `Bearer ${auth.adminToken}`;
  }
  if (auth?.userToken) {
    headers['X-User-Token'] = auth.userToken;
  }
  if (auth?.albumTokens) {
    const values = Object.values(auth.albumTokens).filter(Boolean);
    if (values.length > 0) {
      headers['X-Album-Tokens'] = values.join(',');
    }
  }
  return headers;
}

const DEFAULT_FETCH_OPTS: RequestInit = {
  credentials: API_BASE ? 'include' : 'same-origin',
};

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json')
    ? await res.json().catch(() => null as { error?: string } | null)
    : null;
  if (!res.ok) {
    if (data?.error) {
      throw new Error(data.error);
    }
    if (res.status === 404 || res.status >= 502) {
      throw new BackendUnavailableError();
    }
    throw new Error(`Permintaan gagal (${res.status})`);
  }
  if (!data) {
    throw new BackendUnavailableError();
  }
  return data as T;
}

// --- USER ACCOUNTS & SESSION ---
export async function fetchSessionState(): Promise<SessionStateResponse> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/session'), {
        ...DEFAULT_FETCH_OPTS,
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchSessionState()
  );
}

export async function logoutSession(scope: 'user' | 'admin' | 'all' = 'all'): Promise<void> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/logout'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'GALERI KAMERA',
        },
        body: JSON.stringify({ scope }),
      });
      await parseJsonOrThrow(res);
    },
    () => browserBackend.logoutSession(scope)
  );
}

export async function registerUser(payload: {
  name: string;
  email: string;
  password: string;
  shareToken?: string;
}): Promise<{ token: string; user: AuthUser; adminToken?: string; driveStatus?: DriveWorkspaceStatus }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/register'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.registerUser(payload)
  );
}

export async function loginUser(payload: {
  email: string;
  password: string;
  shareToken?: string;
}): Promise<{ token: string; user: AuthUser; adminToken?: string; driveStatus?: DriveWorkspaceStatus }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/login'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.loginUser(payload)
  );
}

export async function loginUserWithGoogle(payload: {
  idToken: string;
  displayName?: string;
  photoURL?: string | null;
  shareToken?: string;
}): Promise<{ token: string; user: AuthUser; adminToken?: string; driveStatus?: DriveWorkspaceStatus }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/google'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.loginUserWithGoogle()
  );
}

export async function fetchCurrentUser(userToken?: string | null): Promise<{ user: AuthUser }> {
  return withFallback(
    async () => {
      const headers: Record<string, string> = {};
      if (userToken) {
        headers['X-User-Token'] = userToken;
      }
      const res = await fetch(apiUrl('/api/auth/me'), {
        ...DEFAULT_FETCH_OPTS,
        headers,
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchCurrentUser()
  );
}

export async function updateUserProfile(
  name: string,
  auth: AuthContextHeaders
): Promise<{ user: AuthUser }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/profile'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify({ name }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.updateUserProfile(name)
  );
}

export async function changeUserPassword(
  currentPassword: string,
  newPassword: string,
  auth: AuthContextHeaders
): Promise<{ updated: boolean; token?: string; user: AuthUser }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/change-password'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.changeUserPassword(currentPassword, newPassword)
  );
}

export async function requestPasswordReset(email: string): Promise<{
  submitted: boolean;
  deliveryMode?: 'admin-code' | 'email-link';
  message: string;
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/forgot-password'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify({ email }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.requestPasswordReset(email)
  );
}

export async function resetPasswordWithCode(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ reset: boolean }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/reset-password'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.resetPasswordWithCode()
  );
}

// --- AUTH & ADMIN SECURITY ---
export async function setupAdminPin(pin: string): Promise<{ token: string; role: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/setup'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify({ pin }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.setupAdminPin(pin)
  );
}

export async function loginAdmin(pin: string): Promise<{ token: string; role: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify({ pin }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.loginAdmin(pin)
  );
}

export async function loginAdminWithGoogleIdToken(
  idToken: string
): Promise<{ token: string; role: string; email: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/google-login'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify({ idToken }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.loginAdminWithGoogle()
  );
}

export async function changeAdminPin(
  currentPin: string,
  newPin: string,
  auth: AuthContextHeaders
): Promise<{ updated?: boolean; token?: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/change-pin'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ currentPin, newPin }),
      });
      return parseJsonOrThrow<{ updated?: boolean; token?: string }>(res);
    },
    async () => {
      await browserBackend.changeAdminPin(currentPin, newPin);
      return { updated: true };
    }
  );
}

export async function fetchAdminSettings(auth: AuthContextHeaders): Promise<{
  hasCustomPin: boolean;
  managedByEnv: boolean;
  adminGoogleEmail: string | null;
  allowMemberUploads: boolean;
  requireAuthToView: boolean;
  sampleCount: number;
  resetRequests: PasswordResetRequestItem[];
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/settings'), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchAdminSettings()
  );
}

export async function updateMemberUploadSetting(
  allowMemberUploads: boolean,
  auth: AuthContextHeaders
): Promise<{ allowMemberUploads: boolean }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/member-uploads'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ allowMemberUploads }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.updateMemberUploadSetting(allowMemberUploads)
  );
}

export async function updatePrivacyGateSetting(
  requireAuthToView: boolean,
  auth: AuthContextHeaders
): Promise<{ requireAuthToView: boolean }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/privacy-gate'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ requireAuthToView }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.updatePrivacyGateSetting(requireAuthToView)
  );
}

export async function clearSampleGallery(
  auth: AuthContextHeaders
): Promise<{ deletedPhotos: number; deletedAlbums: number }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/admin/clear-samples'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.clearSampleGallery()
  );
}

export async function issueMemberResetCode(
  userId: string,
  auth: AuthContextHeaders
): Promise<{ code: string; expiresAt: string; userEmail: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/reset-code`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    async () => {
      throw new Error('Gunakan fitur reset kata sandi via email Firebase Auth.');
    }
  );
}

export async function updateAdminGoogleBinding(
  email: string | null,
  auth: AuthContextHeaders
): Promise<{ adminGoogleEmail: string | null }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/auth/admin/google-binding'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ email }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.updateAdminGoogleBinding(email)
  );
}

// --- ALBUMS ---
export async function fetchAlbums(
  parentId: string | null,
  auth?: AuthContextHeaders,
  fetchAll = false
): Promise<AlbumItem[]> {
  return withFallback(
    async () => {
      const params = new URLSearchParams();
      if (fetchAll) {
        params.set('all', '1');
      } else if (parentId) {
        params.set('parentId', parentId);
      }
      const res = await fetch(apiUrl(`/api/albums?${params.toString()}`), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<{ albums: AlbumItem[] }>(res);
      return data.albums.map(normalizeAlbumUrls);
    },
    () => browserBackend.fetchAlbums(parentId, fetchAll)
  );
}

export async function fetchBreadcrumbs(albumId: string | null): Promise<BreadcrumbItem[]> {
  if (!albumId) return [{ id: null, name: 'Semua Album' }];
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/albums/${encodeURIComponent(albumId)}/breadcrumbs`), {
        ...DEFAULT_FETCH_OPTS,
      });
      const data = await parseJsonOrThrow<{ breadcrumbs: BreadcrumbItem[] }>(res);
      return data.breadcrumbs;
    },
    () => browserBackend.fetchBreadcrumbs(albumId)
  );
}

export async function createAlbum(
  payload: {
    name: string;
    description?: string;
    parentId?: string | null;
    isPrivate?: boolean;
    accessCode?: string;
  },
  auth: AuthContextHeaders
): Promise<AlbumItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/albums'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<{ album: AlbumItem }>(res);
      return normalizeAlbumUrls(data.album);
    },
    () => browserBackend.createAlbum(payload)
  );
}

export async function updateAlbum(
  albumId: string,
  payload: {
    name?: string;
    description?: string;
    parentId?: string | null;
    coverPhotoId?: string | null;
    isPrivate?: boolean;
    accessCode?: string;
  },
  auth: AuthContextHeaders
): Promise<AlbumItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/albums/${encodeURIComponent(albumId)}`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<{ album: AlbumItem }>(res);
      return normalizeAlbumUrls(data.album);
    },
    () => browserBackend.updateAlbum(albumId, payload)
  );
}

export async function unlockAlbum(albumId: string, accessCode: string): Promise<{ albumToken?: string }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/albums/${encodeURIComponent(albumId)}/unlock`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GALERI KAMERA' },
        body: JSON.stringify({ accessCode }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.unlockAlbum(albumId, accessCode)
  );
}

export async function deleteAlbum(albumId: string, auth: AuthContextHeaders): Promise<void> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/albums/${encodeURIComponent(albumId)}`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'DELETE',
        headers: buildHeaders(auth, false),
      });
      await parseJsonOrThrow(res);
    },
    () => browserBackend.deleteAlbum(albumId)
  );
}

// --- PUBLIC SHOWCASE & PHOTOS ---
export async function fetchShowcase(): Promise<{
  photos: PhotoItem[];
  totalPhotos: number;
  totalAlbums: number;
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/showcase'), {
        ...DEFAULT_FETCH_OPTS,
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.getShowcase()
  );
}

export async function fetchPhotos(
  options: {
    albumId?: string | null;
    favoritesOnly?: boolean;
    q?: string;
    sort?: PhotoSortOption;
    mediaType?: MediaTypeFilter;
    syncStatus?: SyncStatusFilter;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  },
  auth?: AuthContextHeaders
): Promise<{ photos: PhotoItem[]; total: number; hasMore: boolean; nextOffset: number }> {
  return withFallback(
    async () => {
      const params = new URLSearchParams();
      if (options.albumId) params.set('albumId', options.albumId);
      if (options.favoritesOnly) params.set('favorites', '1');
      if (options.q) params.set('q', options.q);
      if (options.sort) params.set('sort', options.sort);
      if (options.mediaType && options.mediaType !== 'all') params.set('mediaType', options.mediaType);
      if (options.syncStatus && options.syncStatus !== 'all') params.set('syncStatus', options.syncStatus);
      if (options.dateFrom) params.set('dateFrom', options.dateFrom);
      if (options.dateTo) params.set('dateTo', options.dateTo);
      if (options.limit) params.set('limit', String(options.limit));
      if (options.offset) params.set('offset', String(options.offset));
      const res = await fetch(apiUrl(`/api/photos?${params.toString()}`), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<{
        photos: PhotoItem[];
        total: number;
        hasMore?: boolean;
        nextOffset?: number;
      }>(res);
      const normalized = data.photos.map(normalizePhotoUrls);
      const nextOffset = data.nextOffset ?? (options.offset || 0) + normalized.length;
      return {
        photos: normalized,
        total: data.total,
        hasMore: data.hasMore ?? nextOffset < data.total,
        nextOffset,
      };
    },
    () => browserBackend.fetchPhotos(options)
  );
}

export async function uploadImageBlob(
  blob: Blob,
  fileName: string,
  auth: AuthContextHeaders
): Promise<{
  storageKey: string;
  url: string;
  fileSize: number;
  mimeType: string;
  mediaType: 'image' | 'video';
}> {
  return withFallback(
    async () => {
      const headers = buildHeaders(auth, false);
      headers['Content-Type'] = blob.type || 'image/jpeg';
      headers['X-File-Name'] = encodeURIComponent(fileName);

      const res = await fetch(apiUrl('/api/storage/upload-binary'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers,
        body: blob,
      });
      const data = await parseJsonOrThrow<{
        storageKey: string;
        url: string;
        fileSize: number;
        mimeType: string;
        mediaType: 'image' | 'video';
      }>(res);
      return {
        ...data,
        url: resolveMediaUrl(data.url),
      };
    },
    () => browserBackend.uploadImageBlob(blob, fileName)
  );
}

export async function createPhotoRecord(
  payload: {
    albumId: string | null;
    title: string;
    caption?: string;
    storageKey: string;
    thumbKey?: string | null;
    mediaType?: 'image' | 'video';
    mimeType?: string;
    fileSize?: number;
    width: number;
    height: number;
    takenAt?: string;
    exif?: ExifMetadata | null;
  },
  auth: AuthContextHeaders
): Promise<PhotoItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/photos'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<{ photo: PhotoItem }>(res);
      return normalizePhotoUrls(data.photo);
    },
    () => browserBackend.createPhotoRecord(payload)
  );
}

export async function updatePhotoMetadata(
  photoId: string,
  payload: {
    title?: string;
    caption?: string;
    takenAt?: string;
    albumId?: string | null;
  },
  auth: AuthContextHeaders
): Promise<PhotoItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/photos/${encodeURIComponent(photoId)}`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<{ photo: PhotoItem }>(res);
      return normalizePhotoUrls(data.photo);
    },
    () => browserBackend.updatePhotoMetadata(photoId, payload)
  );
}

export async function toggleFavoritePhoto(
  photoId: string,
  auth?: AuthContextHeaders
): Promise<{ id: string; isFavorite: boolean }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/photos/${encodeURIComponent(photoId)}/favorite`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.toggleFavoritePhoto(photoId)
  );
}

export async function deletePhoto(photoId: string, auth: AuthContextHeaders): Promise<void> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/photos/${encodeURIComponent(photoId)}`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'DELETE',
        headers: buildHeaders(auth, false),
      });
      await parseJsonOrThrow(res);
    },
    () => browserBackend.deletePhoto(photoId)
  );
}

export async function batchMovePhotos(
  photoIds: string[],
  targetAlbumId: string | null,
  auth: AuthContextHeaders
): Promise<{ movedCount: number; targetAlbumId: string | null }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/photos/batch-move'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ photoIds, targetAlbumId }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.batchMovePhotos(photoIds, targetAlbumId)
  );
}

export async function batchDeletePhotos(
  photoIds: string[],
  auth: AuthContextHeaders
): Promise<{ deletedCount: number }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/photos/batch-delete'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ photoIds }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.batchDeletePhotos(photoIds)
  );
}

// --- TRASH & BACKUP ---
export async function fetchTrash(auth: AuthContextHeaders): Promise<TrashSummary> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/trash'), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<TrashSummary>(res);
      return {
        albums: data.albums.map(normalizeAlbumUrls),
        photos: data.photos.map(normalizePhotoUrls),
      };
    },
    () => browserBackend.fetchTrash()
  );
}

export async function restoreFromTrash(
  payload: { albumIds?: string[]; photoIds?: string[] },
  auth: AuthContextHeaders
): Promise<{ restoredAlbums: number; restoredPhotos: number }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/trash/restore'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.restoreFromTrash(payload)
  );
}

export async function purgeTrash(
  payload: { albumIds?: string[]; photoIds?: string[]; emptyAll?: boolean },
  auth: AuthContextHeaders
): Promise<{ purgedAlbums: number; purgedPhotos: number }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/trash/purge'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'DELETE',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.purgeTrash(payload)
  );
}

export async function exportGalleryBackup(auth: AuthContextHeaders): Promise<unknown> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/backup/export'), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.exportGalleryBackup()
  );
}

// --- SHARE LINKS & QR ---
export async function createShareLink(
  payload: {
    albumId: string | null;
    mode: ShareMode;
    assignedRole?: ShareAssignedRole;
    title: string;
    expiresIn: ShareExpiryOption;
  },
  auth?: AuthContextHeaders
): Promise<ShareLinkItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/share-links'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<{ shareLink: ShareLinkItem }>(res);
      return data.shareLink;
    },
    () => browserBackend.createShareLink(payload)
  );
}

export async function fetchShareLinks(auth: AuthContextHeaders): Promise<ShareLinkItem[]> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/share-links'), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<{ shareLinks: ShareLinkItem[] }>(res);
      return data.shareLinks;
    },
    () => browserBackend.fetchShareLinks()
  );
}

export async function deleteShareLink(id: string, auth: AuthContextHeaders): Promise<void> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/share-links/${encodeURIComponent(id)}`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'DELETE',
        headers: buildHeaders(auth, false),
      });
      await parseJsonOrThrow(res);
    },
    () => browserBackend.deleteShareLink(id)
  );
}

export async function resolveShareLinkInfo(token: string): Promise<ShareInviteInfo> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/share/${encodeURIComponent(token)}/info`), {
        ...DEFAULT_FETCH_OPTS,
      });
      const data = await parseJsonOrThrow<{ invite: ShareInviteInfo }>(res);
      return data.invite;
    },
    () => browserBackend.resolveShareLinkInfo(token)
  );
}

export async function resolveShareLink(
  token: string,
  auth?: AuthContextHeaders
): Promise<ResolvedShareView> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/share/${encodeURIComponent(token)}`), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<{ share: ResolvedShareView }>(res);
      return {
        ...data.share,
        photos: data.share.photos.map(normalizePhotoUrls),
      };
    },
    () => browserBackend.resolveShareLink(token)
  );
}

// --- GOOGLE DRIVE LINKS & ADMIN WORKSPACE BRIDGE ---
export async function fetchWorkspaceDriveStatus(): Promise<{ driveStatus: DriveWorkspaceStatus }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/drive/status'), {
        ...DEFAULT_FETCH_OPTS,
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchDriveStatus()
  );
}

export async function registerAdminDriveSession(
  accessToken: string,
  auth: AuthContextHeaders
): Promise<{
  driveStatus: DriveWorkspaceStatus;
  syncResult?: { foldersSynced: number; photosSynced: number; errors: number };
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/drive/session'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth),
        body: JSON.stringify({ accessToken }),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchDriveStatus()
  );
}

export async function clearWorkspaceDriveSession(
  auth: AuthContextHeaders
): Promise<{ driveStatus: DriveWorkspaceStatus }> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/drive/session'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'DELETE',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchDriveStatus()
  );
}

export async function syncPendingWorkspaceDrive(auth: AuthContextHeaders): Promise<{
  driveStatus: DriveWorkspaceStatus;
  syncResult: { foldersSynced: number; photosSynced: number; errors: number };
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/drive/sync-pending'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    async () => {
      const status = await browserBackend.fetchDriveStatus();
      return { ...status, syncResult: { foldersSynced: 0, photosSynced: 0, errors: 0 } };
    }
  );
}

export interface TwoWaySyncResult {
  foldersPulled: number;
  photosPulled: number;
  foldersPushed: number;
  photosPushed: number;
  itemsTrashed: number;
  updatedItems: number;
  errors: number;
  throttled?: boolean;
}

export async function syncTwoWayDrive(auth: AuthContextHeaders): Promise<{
  driveStatus: DriveWorkspaceStatus;
  syncResult: TwoWaySyncResult;
}> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/drive/sync'), {
        ...DEFAULT_FETCH_OPTS,
        method: 'POST',
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.syncTwoWayWorkspace()
  );
}

export async function startServerDriveOAuth(
  auth: AuthContextHeaders
): Promise<{ authUrl: string; redirectUri: string }> {
  if (!(await isNodeBackendAvailable())) {
    throw new Error(
      'Koneksi Google Drive permanen (24/7) memerlukan backend Node.js (atur VITE_API_BASE_URL ke server backend Anda) atau gunakan tombol Masuk Google Drive di browser.'
    );
  }
  const res = await fetch(apiUrl('/api/drive/oauth/start'), {
    ...DEFAULT_FETCH_OPTS,
    headers: buildHeaders(auth, false),
  });
  return parseJsonOrThrow(res);
}

// --- ACTIVITY LOGS ---
export async function fetchActivityLogs(
  options: { category?: ActivityCategory; limit?: number; offset?: number },
  auth: AuthContextHeaders
): Promise<{ logs: ActivityLogItem[]; total: number; hasMore: boolean }> {
  return withFallback(
    async () => {
      const params = new URLSearchParams();
      if (options.category && options.category !== 'all') params.set('category', options.category);
      if (options.limit) params.set('limit', String(options.limit));
      if (options.offset) params.set('offset', String(options.offset));
      const res = await fetch(apiUrl(`/api/activity-logs?${params.toString()}`), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      return parseJsonOrThrow(res);
    },
    () => browserBackend.fetchActivityLogs(options)
  );
}

export async function linkAlbumToDrive(
  albumId: string,
  driveFolderId: string | null,
  auth: AuthContextHeaders
): Promise<AlbumItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/albums/${encodeURIComponent(albumId)}/drive-link`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify({ driveFolderId }),
      });
      const data = await parseJsonOrThrow<{ album: AlbumItem }>(res);
      return normalizeAlbumUrls(data.album);
    },
    () => browserBackend.linkAlbumToDrive(albumId, driveFolderId)
  );
}

export async function linkPhotoToDrive(
  photoId: string,
  driveFileId: string | null,
  driveWebUrl: string | null,
  auth: AuthContextHeaders
): Promise<PhotoItem> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/photos/${encodeURIComponent(photoId)}/drive-link`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify({ driveFileId, driveWebUrl }),
      });
      const data = await parseJsonOrThrow<{ photo: PhotoItem }>(res);
      return normalizePhotoUrls(data.photo);
    },
    () => browserBackend.linkPhotoToDrive(photoId, driveFileId, driveWebUrl)
  );
}

// --- WORKSPACE USERS & ROLES ---
export async function fetchWorkspaceUsers(
  auth: AuthContextHeaders
): Promise<WorkspaceUserSummary[]> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl('/api/admin/users'), {
        ...DEFAULT_FETCH_OPTS,
        headers: buildHeaders(auth, false),
      });
      const data = await parseJsonOrThrow<{ users: WorkspaceUserSummary[] }>(res);
      return data.users;
    },
    () => browserBackend.fetchWorkspaceUsers()
  );
}

export async function updateWorkspaceUserRole(
  userId: string,
  role: UserRole,
  auth: AuthContextHeaders
): Promise<AuthUser> {
  return withFallback(
    async () => {
      const res = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(userId)}/role`), {
        ...DEFAULT_FETCH_OPTS,
        method: 'PATCH',
        headers: buildHeaders(auth),
        body: JSON.stringify({ role }),
      });
      const data = await parseJsonOrThrow<{ user: AuthUser }>(res);
      return data.user;
    },
    () => browserBackend.updateWorkspaceUserRole(userId, role)
  );
}
