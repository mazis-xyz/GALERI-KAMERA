import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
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
import { firebaseAuth } from './firebase';

const DB_NAME = 'galerikamera-serverless-v1';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_OBJECTS = 'objects';
const MAX_BLOB_URL_CACHE = 300;
let stateWriteChain: Promise<unknown> = Promise.resolve();
let initialSeedPromise: Promise<GalleryDbState> | null = null;

interface StoredAlbum {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  isPrivate: boolean;
  accessCodeHash: string | null;
  coverPhotoId: string | null;
  createdBy?: string | null;
  driveFolderId: string | null;
  deletedAt: string | null;
  createdAt: string;
}

interface StoredPhoto {
  id: string;
  albumId: string | null;
  title: string;
  caption: string;
  storageType: 'sample' | 'idb';
  storageKey: string;
  thumbKey: string | null;
  mediaType: 'image' | 'video';
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
  isFavorite: boolean;
  driveFileId: string | null;
  driveWebUrl: string | null;
  exif: ExifMetadata | null;
  uploadedBy?: string | null;
  deletedAt: string | null;
  takenAt: string;
  createdAt: string;
}

interface StoredShareLink {
  id: string;
  token: string;
  albumId: string | null;
  mode: ShareMode;
  assignedRole?: ShareAssignedRole;
  createdBy?: string | null;
  title: string;
  expiresAt: string | null;
  createdAt: string;
}

interface GalleryDbState {
  albums: StoredAlbum[];
  photos: StoredPhoto[];
  userFavorites: Record<string, string[]>;
  shareLinks: StoredShareLink[];
  activityLogs?: ActivityLogItem[];
  settings: {
    adminPinHash: string | null;
    adminGoogleEmail: string | null;
    allowMemberUploads: boolean;
    requireAuthToView?: boolean;
    samplesCleared: boolean;
  };
}

let dbPromise: Promise<IDBDatabase> | null = null;
const blobUrlCache = new Map<string, string>();
let memoryAdminActive = false;
const memoryUnlockedAlbums = new Set<string>();

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
      if (!db.objectStoreNames.contains(STORE_OBJECTS)) {
        db.createObjectStore(STORE_OBJECTS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan lokal browser.'));
  });
  return dbPromise;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function pbkdf2Hex(secret: string, saltHex: string, iterations = 100_000): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashSecret(secret: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const derived = await pbkdf2Hex(secret, salt, 100_000);
  return `pbkdf2:100000:${salt}:${derived}`;
}

async function verifySecret(secret: string, stored: string | null): Promise<boolean> {
  if (!stored || !stored.includes(':')) return false;
  const parts = stored.split(':');
  if (parts[0] === 'pbkdf2' && parts.length === 4) {
    const iterations = Number(parts[1]) || 100_000;
    const salt = parts[2];
    const expected = parts[3];
    const actual = await pbkdf2Hex(secret, salt, iterations);
    return timingSafeHexEqual(actual, expected);
  }
  if (parts.length === 2) {
    const [salt, expected] = parts;
    const actual = await sha256Hex(`${salt}:${secret}`);
    return timingSafeHexEqual(actual, expected);
  }
  return false;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

async function buildInitialSeed(): Promise<GalleryDbState> {
  const randomPin = crypto.randomUUID().slice(0, 12);
  const privateAlbumHash = await hashSecret(randomPin);
  return {
    albums: [
      {
        id: 'alb-momen-hangat',
        name: 'Momen Hangat',
        description: 'Kumpulan potret bunga, kopi pagi, dan piknik sore penuh cahaya keemasan.',
        parentId: null,
        isPrivate: false,
        accessCodeHash: null,
        coverPhotoId: 'pho-golden-bloom',
        driveFolderId: null,
        deletedAt: null,
        createdAt: '2026-10-02T09:00:00.000Z',
      },
      {
        id: 'alb-perjalanan',
        name: 'Jejak Perjalanan',
        description: 'Pantai senja, kabut pegunungan, dan lentera malam yang tak terlupakan.',
        parentId: null,
        isPrivate: false,
        accessCodeHash: null,
        coverPhotoId: 'pho-mountain-mist',
        driveFolderId: null,
        deletedAt: null,
        createdAt: '2026-10-14T11:30:00.000Z',
      },
      {
        id: 'alb-senja-bali',
        name: 'Senja di Pesisir',
        description: 'Sub-album khusus langit sore dan ombak tenang di tepi tebing.',
        parentId: 'alb-perjalanan',
        isPrivate: false,
        accessCodeHash: null,
        coverPhotoId: 'pho-coastal-sunset',
        driveFolderId: null,
        deletedAt: null,
        createdAt: '2026-11-05T16:45:00.000Z',
      },
      {
        id: 'alb-catatan-privat',
        name: 'Diari Pribadi',
        description: 'Album terkunci dengan kode akses pribadi.',
        parentId: null,
        isPrivate: true,
        accessCodeHash: privateAlbumHash,
        coverPhotoId: 'pho-twilight-lanterns',
        driveFolderId: null,
        deletedAt: null,
        createdAt: '2026-12-01T08:00:00.000Z',
      },
    ],
    photos: [
      {
        id: 'pho-golden-bloom',
        albumId: 'alb-momen-hangat',
        title: 'Peony di Jendela Pagi',
        caption: 'Cahaya matahari pagi menyentuh kelopak peony lembut dan vas keramik.',
        storageType: 'sample',
        storageKey: 'golden-bloom.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1200,
        height: 1600,
        isFavorite: true,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-12-02T07:45:00.000Z',
        createdAt: '2026-12-02T07:50:00.000Z',
      },
      {
        id: 'pho-garden-picnic',
        albumId: 'alb-momen-hangat',
        title: 'Piknik Padang Bunga',
        caption: 'Sore yang damai bersama keranjang rotan, stroberi segar, dan pita sutra.',
        storageType: 'sample',
        storageKey: 'garden-picnic.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1200,
        height: 1600,
        isFavorite: true,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-12-01T16:20:00.000Z',
        createdAt: '2026-12-01T16:30:00.000Z',
      },
      {
        id: 'pho-coastal-sunset',
        albumId: 'alb-senja-bali',
        title: 'Langit Aprikot di Tebing',
        caption: 'Ombak biru lembut bertemu cahaya senja keemasan di ufuk barat.',
        storageType: 'sample',
        storageKey: 'coastal-sunset.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1600,
        height: 1200,
        isFavorite: true,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-11-19T17:55:00.000Z',
        createdAt: '2026-11-19T18:05:00.000Z',
      },
      {
        id: 'pho-coffee-morning',
        albumId: 'alb-momen-hangat',
        title: 'Latte & Jurnal Pagi',
        caption: 'Ritual pagi tenang dengan es kopi susu, croissant hangat, dan bunga kamomil.',
        storageType: 'sample',
        storageKey: 'coffee-morning.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1400,
        height: 1400,
        isFavorite: false,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-11-08T08:15:00.000Z',
        createdAt: '2026-11-08T08:25:00.000Z',
      },
      {
        id: 'pho-mountain-mist',
        albumId: 'alb-perjalanan',
        title: 'Kabut Fajar Pegunungan',
        caption: 'Sinar pertama pagi menembus kabut pinus di jalur perbukitan.',
        storageType: 'sample',
        storageKey: 'mountain-mist.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1600,
        height: 900,
        isFavorite: true,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-10-22T05:50:00.000Z',
        createdAt: '2026-10-22T06:10:00.000Z',
      },
      {
        id: 'pho-twilight-lanterns',
        albumId: 'alb-catatan-privat',
        title: 'Lentera Lorong Senja',
        caption: 'Pantulan hangat lentera kertas di jalan batu yang basah selepas hujan.',
        storageType: 'sample',
        storageKey: 'twilight-lanterns.jpg',
        thumbKey: null,
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 0,
        width: 1200,
        height: 1600,
        isFavorite: true,
        driveFileId: null,
        driveWebUrl: null,
        exif: null,
        deletedAt: null,
        takenAt: '2026-09-18T19:10:00.000Z',
        createdAt: '2026-09-18T19:20:00.000Z',
      },
    ],
    userFavorites: {},
    shareLinks: [],
    activityLogs: [],
    settings: {
      adminPinHash: null,
      adminGoogleEmail: (import.meta.env.VITE_ADMIN_GOOGLE_EMAIL || 'mohabdulazis89@gmail.com').trim().toLowerCase() || null,
      allowMemberUploads: true,
      requireAuthToView: false,
      samplesCleared: false,
    },
  };
}

function appendBrowserActivity(
  state: GalleryDbState,
  entry: Omit<ActivityLogItem, 'id' | 'createdAt' | 'source'> & { source?: 'web' | 'drive' | 'system' }
): void {
  if (!Array.isArray(state.activityLogs)) {
    state.activityLogs = [];
  }
  state.activityLogs.unshift({
    id: makeId('act'),
    actorId: entry.actorId,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityName: entry.entityName,
    details: entry.details,
    source: entry.source || 'web',
    createdAt: new Date().toISOString(),
  });
  if (state.activityLogs.length > 250) {
    state.activityLogs = state.activityLogs.slice(0, 250);
  }
}

async function readState(): Promise<GalleryDbState> {
  await stateWriteChain.catch(() => {});
  const db = await openDb();
  const existing = await new Promise<GalleryDbState | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_STATE, 'readonly');
    const req = tx.objectStore(STORE_STATE).get('gallery');
    req.onsuccess = () => resolve(req.result as GalleryDbState | undefined);
    req.onerror = () => reject(req.error);
  });
  if (existing) {
    return {
      ...existing,
      userFavorites: existing.userFavorites || {},
      shareLinks: existing.shareLinks || [],
      activityLogs: existing.activityLogs || [],
      settings: {
        adminPinHash: existing.settings?.adminPinHash ?? null,
        adminGoogleEmail:
          existing.settings?.adminGoogleEmail ??
          ((import.meta.env.VITE_ADMIN_GOOGLE_EMAIL || 'mohabdulazis89@gmail.com').trim().toLowerCase() || null),
        allowMemberUploads: Boolean(existing.settings?.allowMemberUploads),
        requireAuthToView: Boolean(existing.settings?.requireAuthToView),
        samplesCleared: Boolean(existing.settings?.samplesCleared),
      },
    };
  }
  if (!initialSeedPromise) {
    initialSeedPromise = (async () => {
      const seed = await buildInitialSeed();
      await writeState(seed);
      return seed;
    })().finally(() => {
      initialSeedPromise = null;
    });
  }
  return initialSeedPromise;
}

async function writeState(state: GalleryDbState): Promise<void> {
  const run = async () => {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      tx.objectStore(STORE_STATE).put(state, 'gallery');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  };
  const next = stateWriteChain.then(run, run);
  stateWriteChain = next.catch(() => {});
  return next;
}

function setCachedBlobUrl(storageKey: string, url: string): void {
  const prev = blobUrlCache.get(storageKey);
  if (prev && prev !== url) {
    URL.revokeObjectURL(prev);
  }
  blobUrlCache.set(storageKey, url);
  if (blobUrlCache.size > MAX_BLOB_URL_CACHE) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (oldestKey && oldestKey !== storageKey) {
      const oldUrl = blobUrlCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      blobUrlCache.delete(oldestKey);
    }
  }
}

async function putObjectBlob(storageKey: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OBJECTS, 'readwrite');
    tx.objectStore(STORE_OBJECTS).put(blob, storageKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const url = URL.createObjectURL(blob);
  setCachedBlobUrl(storageKey, url);
}

async function deleteObjectBlob(storageKey: string): Promise<void> {
  const cached = blobUrlCache.get(storageKey);
  if (cached) {
    URL.revokeObjectURL(cached);
    blobUrlCache.delete(storageKey);
  }
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_OBJECTS, 'readwrite');
    tx.objectStore(STORE_OBJECTS).delete(storageKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function resolveStorageUrl(storageType: 'sample' | 'idb', storageKey: string | null): Promise<string> {
  if (!storageKey) return '';
  if (storageType === 'sample') {
    return `/samples/${storageKey}`;
  }
  const cached = blobUrlCache.get(storageKey);
  if (cached) return cached;
  const db = await openDb();
  const blob = await new Promise<Blob | undefined>((resolve) => {
    const tx = db.transaction(STORE_OBJECTS, 'readonly');
    const req = tx.objectStore(STORE_OBJECTS).get(storageKey);
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => resolve(undefined);
  });
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  setCachedBlobUrl(storageKey, url);
  return url;
}

function firebaseUserToAuthUser(user: FirebaseUser, adminGoogleEmail: string | null): AuthUser {
  const email = (user.email || '').toLowerCase();
  const isOwner = Boolean(email && adminGoogleEmail && email === adminGoogleEmail.toLowerCase());
  const usesPassword = user.providerData.some((p) => p.providerId === 'password');
  const usesGoogle = user.providerData.some((p) => p.providerId === 'google.com');
  return {
    id: user.uid,
    name: user.displayName || email.split('@')[0] || 'Pengguna',
    email,
    role: isOwner ? 'admin' : 'contributor',
    provider: usesGoogle && !usesPassword ? 'google' : 'password',
    hasPassword: usesPassword,
    avatarUrl: user.photoURL || null,
    createdAt: user.metadata.creationTime || new Date().toISOString(),
  };
}

function mapFirebaseWriteError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return new Error('Email ini sudah terdaftar. Silakan masuk.');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return new Error('Email atau kata sandi salah.');
    case 'auth/weak-password':
      return new Error('Kata sandi minimal 6 karakter.');
    case 'auth/invalid-email':
      return new Error('Format email tidak valid.');
    case 'auth/requires-recent-login':
      return new Error('Demi keamanan, keluar lalu masuk kembali sebelum mengubah kata sandi.');
    case 'auth/too-many-requests':
      return new Error('Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.');
    default:
      return err instanceof Error ? err : new Error('Gagal memproses akun.');
  }
}

async function getReadyFirebaseUser(): Promise<FirebaseUser | null> {
  if (firebaseAuth.currentUser) {
    return firebaseAuth.currentUser;
  }
  return new Promise((resolve) => {
    let settled = false;
    const unsubscribe = onAuthStateChanged(
      firebaseAuth,
      (user) => {
        if (settled) return;
        settled = true;
        unsubscribe();
        resolve(user);
      },
      () => {
        if (settled) return;
        settled = true;
        unsubscribe();
        resolve(firebaseAuth.currentUser);
      }
    );
  });
}

async function isCurrentAdmin(state: GalleryDbState): Promise<boolean> {
  if (memoryAdminActive) return true;
  const user = await getReadyFirebaseUser();
  if (!user?.email || !state.settings.adminGoogleEmail) return false;
  return user.email.toLowerCase() === state.settings.adminGoogleEmail.toLowerCase();
}

function hasAlbumAccess(state: GalleryDbState, albumId: string | null, isAdmin: boolean): boolean {
  if (!albumId) return true;
  let curr: string | null = albumId;
  const seen = new Set<string>();
  while (curr && !seen.has(curr)) {
    seen.add(curr);
    const alb = state.albums.find((a) => a.id === curr && !a.deletedAt);
    if (!alb) return false;
    if (!isAdmin && alb.isPrivate && !memoryUnlockedAlbums.has(alb.id)) {
      return false;
    }
    curr = alb.parentId;
  }
  return true;
}

async function serializePhoto(
  state: GalleryDbState,
  photo: StoredPhoto,
  favSet: Set<string> | null,
  viewer?: { isAdmin?: boolean; userId?: string | null }
): Promise<PhotoItem> {
  const url = await resolveStorageUrl(photo.storageType, photo.storageKey);
  const thumbUrl = photo.thumbKey
    ? await resolveStorageUrl(photo.storageType, photo.thumbKey)
    : url;
  const album = photo.albumId ? state.albums.find((a) => a.id === photo.albumId) : undefined;
  const uploadedBy = photo.uploadedBy ?? null;
  const allowActions = Boolean(viewer?.isAdmin || viewer?.userId);
  const canManage = Boolean(
    viewer?.isAdmin || (viewer?.userId && uploadedBy && uploadedBy === viewer.userId)
  );
  return {
    id: photo.id,
    albumId: photo.albumId,
    albumName: album?.name ?? null,
    title: photo.title,
    caption: photo.caption,
    url,
    thumbUrl,
    downloadUrl: allowActions ? url : '',
    mediaType: photo.mediaType,
    mimeType: photo.mimeType,
    fileSize: photo.fileSize,
    width: photo.width,
    height: photo.height,
    isFavorite: favSet ? favSet.has(photo.id) : photo.isFavorite,
    uploadedBy,
    canManage,
    driveFileId: photo.driveFileId,
    driveWebUrl: allowActions ? photo.driveWebUrl : null,
    exif: photo.exif,
    deletedAt: photo.deletedAt,
    takenAt: photo.takenAt,
    createdAt: photo.createdAt,
  };
}

async function serializeAlbum(
  state: GalleryDbState,
  album: StoredAlbum,
  isAdmin: boolean
): Promise<AlbumItem> {
  const isUnlocked = !album.isPrivate || isAdmin || memoryUnlockedAlbums.has(album.id);
  const albumPhotos = state.photos.filter((p) => p.albumId === album.id && !p.deletedAt);
  const childCount = state.albums.filter((a) => a.parentId === album.id && !a.deletedAt).length;
  let coverUrl: string | null = null;
  if (isUnlocked) {
    const coverPhoto =
      (album.coverPhotoId ? albumPhotos.find((p) => p.id === album.coverPhotoId) : undefined) ||
      albumPhotos[0];
    if (coverPhoto) {
      coverUrl = await resolveStorageUrl(coverPhoto.storageType, coverPhoto.thumbKey || coverPhoto.storageKey);
    }
  }
  return {
    id: album.id,
    name: album.name,
    description: album.description,
    parentId: album.parentId,
    isPrivate: album.isPrivate,
    isUnlocked,
    coverPhotoId: album.coverPhotoId,
    coverUrl,
    photoCount: albumPhotos.length,
    childCount,
    driveFolderId: album.driveFolderId,
    deletedAt: album.deletedAt,
    createdAt: album.createdAt,
  };
}

async function requireContributorOrAdmin(): Promise<{ state: GalleryDbState; userId: string | null }> {
  const state = await readState();
  const isAdmin = await isCurrentAdmin(state);
  const user = await getReadyFirebaseUser();
  if (!isAdmin && !user) {
    throw new Error('Silakan daftar atau masuk terlebih dahulu untuk mengunggah media atau membuat album.');
  }
  return { state, userId: user?.uid ?? null };
}

async function requireAdmin(): Promise<GalleryDbState> {
  const state = await readState();
  if (!(await isCurrentAdmin(state))) {
    throw new Error('Akses admin diperlukan. Silakan masuk terlebih dahulu.');
  }
  return state;
}

export const browserBackend = {
  async fetchSessionState(): Promise<SessionStateResponse> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    const isAdmin = await isCurrentAdmin(state);
    const pendingAlbums = state.albums.filter((a) => !a.deletedAt && !a.driveFolderId).length;
    const pendingPhotos = state.photos.filter((p) => !p.deletedAt && !p.driveFileId).length;
    return {
      user: fbUser ? firebaseUserToAuthUser(fbUser, state.settings.adminGoogleEmail) : null,
      isAdmin,
      allowMemberUploads: state.settings.allowMemberUploads,
      requireAuthToView: Boolean(state.settings.requireAuthToView),
      needsAdminSetup: !state.settings.adminPinHash,
      driveStatus: {
        connected: false,
        adminEmail: state.settings.adminGoogleEmail,
        rootFolderId: null,
        updatedAt: null,
        lastTwoWaySyncAt: null,
        lastSyncSummary: null,
        persistentAuth: false,
        pendingAlbums,
        pendingPhotos,
      },
    };
  },

  async logoutSession(scope: 'user' | 'admin' | 'all'): Promise<void> {
    if (scope === 'admin' || scope === 'all') {
      memoryAdminActive = false;
    }
    if (scope === 'user' || scope === 'all') {
      await signOut(firebaseAuth).catch(() => {});
    }
  },

  async registerUser(payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ token: string; user: AuthUser; driveStatus?: DriveWorkspaceStatus }> {
    try {
      const state = await readState();
      const cred = await createUserWithEmailAndPassword(
        firebaseAuth,
        payload.email.trim(),
        payload.password
      );
      await updateProfile(cred.user, { displayName: payload.name.trim() });
      const user = firebaseUserToAuthUser(cred.user, state.settings.adminGoogleEmail);
      appendBrowserActivity(state, {
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        action: 'user_registered',
        entityType: 'user',
        entityId: user.id,
        entityName: user.name,
        details: `Mendaftar akun baru (${user.email})`,
      });
      await writeState(state);
      const { driveStatus } = await this.fetchDriveStatus();
      return { token: 'firebase-session', user, driveStatus };
    } catch (err) {
      throw mapFirebaseWriteError(err);
    }
  },

  async loginUser(payload: {
    email: string;
    password: string;
  }): Promise<{ token: string; user: AuthUser; adminToken?: string; driveStatus?: DriveWorkspaceStatus }> {
    try {
      const state = await readState();
      const cred = await signInWithEmailAndPassword(firebaseAuth, payload.email.trim(), payload.password);
      const user = firebaseUserToAuthUser(cred.user, state.settings.adminGoogleEmail);
      const isAdmin = await isCurrentAdmin(state);
      appendBrowserActivity(state, {
        actorId: user.id,
        actorName: user.name,
        actorRole: isAdmin ? 'admin' : user.role,
        action: 'user_login',
        entityType: 'user',
        entityId: user.id,
        entityName: user.name,
        details: 'Masuk ke workspace',
      });
      await writeState(state);
      const { driveStatus } = await this.fetchDriveStatus();
      return {
        token: 'firebase-session',
        user,
        ...(isAdmin ? { adminToken: 'firebase-admin' } : {}),
        driveStatus,
      };
    } catch (err) {
      throw mapFirebaseWriteError(err);
    }
  },

  async loginUserWithGoogle(): Promise<{
    token: string;
    user: AuthUser;
    adminToken?: string;
    driveStatus?: DriveWorkspaceStatus;
  }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (!fbUser) {
      throw new Error('Sesi Google tidak ditemukan. Silakan masuk ulang.');
    }
    const user = firebaseUserToAuthUser(fbUser, state.settings.adminGoogleEmail);
    const isAdmin = await isCurrentAdmin(state);
    if (isAdmin) memoryAdminActive = true;
    appendBrowserActivity(state, {
      actorId: user.id,
      actorName: user.name,
      actorRole: isAdmin ? 'admin' : user.role,
      action: 'user_login',
      entityType: 'user',
      entityId: user.id,
      entityName: user.name,
      details: 'Masuk dengan akun Google',
    });
    await writeState(state);
    const { driveStatus } = await this.fetchDriveStatus();
    return {
      token: 'firebase-session',
      user,
      ...(isAdmin ? { adminToken: 'firebase-admin' } : {}),
      driveStatus,
    };
  },

  async fetchCurrentUser(): Promise<{ user: AuthUser }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (!fbUser) {
      throw new Error('Sesi pengguna tidak ditemukan.');
    }
    return { user: firebaseUserToAuthUser(fbUser, state.settings.adminGoogleEmail) };
  },

  async updateUserProfile(name: string): Promise<{ user: AuthUser }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (!fbUser) throw new Error('Silakan masuk ke akun Anda terlebih dahulu.');
    await updateProfile(fbUser, { displayName: name.trim() });
    return { user: firebaseUserToAuthUser(fbUser, state.settings.adminGoogleEmail) };
  },

  async changeUserPassword(
    currentPassword: string,
    newPassword: string
  ): Promise<{ updated: boolean; user: AuthUser }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (!fbUser || !fbUser.email) throw new Error('Silakan masuk ke akun Anda terlebih dahulu.');
    try {
      if (fbUser.providerData.some((p) => p.providerId === 'password')) {
        if (!currentPassword) {
          throw new Error('Kata sandi saat ini wajib diisi.');
        }
        const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
        await reauthenticateWithCredential(fbUser, cred);
      }
      await updatePassword(fbUser, newPassword);
      return {
        updated: true,
        user: firebaseUserToAuthUser(fbUser, state.settings.adminGoogleEmail),
      };
    } catch (err) {
      throw mapFirebaseWriteError(err);
    }
  },

  async requestPasswordReset(email: string): Promise<{
    submitted: boolean;
    deliveryMode: 'email-link' | 'admin-code';
    message: string;
  }> {
    try {
      await sendPasswordResetEmail(firebaseAuth, email.trim());
      return {
        submitted: true,
        deliveryMode: 'email-link',
        message: 'Tautan atur ulang kata sandi telah dikirim ke email Anda melalui Firebase Auth. Periksa kotak masuk atau folder spam.',
      };
    } catch {
      return {
        submitted: true,
        deliveryMode: 'email-link',
        message: 'Jika email terdaftar, tautan atur ulang kata sandi telah dikirimkan ke kotak masuk Anda.',
      };
    }
  },

  async resetPasswordWithCode(): Promise<{ reset: boolean }> {
    throw new Error('Gunakan tautan reset kata sandi yang dikirim ke email Anda melalui menu Lupa Kata Sandi.');
  },

  async setupAdminPin(pin: string): Promise<{ token: string; role: string }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (fbUser && !(await isCurrentAdmin(state))) {
      throw new Error('Akun kolaboratif tidak memiliki kewenangan untuk mengaktifkan Mode Admin.');
    }
    if (state.settings.adminPinHash) {
      throw new Error('PIN Admin sudah dikonfigurasi.');
    }
    state.settings.adminPinHash = await hashSecret(pin.trim());
    await writeState(state);
    memoryAdminActive = true;
    return { token: 'local-admin-session', role: 'admin' };
  },

  async loginAdmin(pin: string): Promise<{ token: string; role: string }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (fbUser && !(await isCurrentAdmin(state))) {
      throw new Error('Akun kolaboratif tidak memiliki kewenangan untuk beralih ke Mode Admin.');
    }
    if (!state.settings.adminPinHash) {
      throw new Error('PIN Admin belum dikonfigurasi. Silakan buat PIN Admin terlebih dahulu.');
    }
    const ok = await verifySecret(pin.trim(), state.settings.adminPinHash);
    if (!ok) {
      throw new Error('PIN Admin tidak valid.');
    }
    memoryAdminActive = true;
    return { token: 'local-admin-session', role: 'admin' };
  },

  async loginAdminWithGoogle(): Promise<{ token: string; role: string; email: string }> {
    const state = await readState();
    const fbUser = await getReadyFirebaseUser();
    if (!fbUser?.email) {
      throw new Error('Silakan masuk dengan Google terlebih dahulu.');
    }
    const email = fbUser.email.toLowerCase();
    const allowed = (state.settings.adminGoogleEmail || '').toLowerCase();
    if (!allowed || email !== allowed) {
      throw new Error('Akun Google ini belum ditautkan sebagai Admin.');
    }
    memoryAdminActive = true;
    return { token: 'firebase-admin', role: 'admin', email };
  },

  async changeAdminPin(currentPin: string, newPin: string): Promise<void> {
    const state = await requireAdmin();
    if (state.settings.adminPinHash) {
      const ok = await verifySecret(currentPin.trim(), state.settings.adminPinHash);
      if (!ok) throw new Error('PIN saat ini salah.');
    }
    state.settings.adminPinHash = await hashSecret(newPin.trim());
    await writeState(state);
  },

  async fetchAdminSettings(): Promise<{
    hasCustomPin: boolean;
    managedByEnv: boolean;
    adminGoogleEmail: string | null;
    allowMemberUploads: boolean;
    requireAuthToView: boolean;
    sampleCount: number;
    resetRequests: PasswordResetRequestItem[];
  }> {
    const state = await requireAdmin();
    const sampleCount = state.photos.filter((p) => p.storageType === 'sample' && !p.deletedAt).length;
    return {
      hasCustomPin: Boolean(state.settings.adminPinHash),
      managedByEnv: false,
      adminGoogleEmail: state.settings.adminGoogleEmail,
      allowMemberUploads: state.settings.allowMemberUploads,
      requireAuthToView: Boolean(state.settings.requireAuthToView),
      sampleCount,
      resetRequests: [],
    };
  },

  async updateMemberUploadSetting(allowMemberUploads: boolean): Promise<{ allowMemberUploads: boolean }> {
    const state = await requireAdmin();
    state.settings.allowMemberUploads = allowMemberUploads;
    await writeState(state);
    return { allowMemberUploads };
  },

  async updatePrivacyGateSetting(requireAuthToView: boolean): Promise<{ requireAuthToView: boolean }> {
    const state = await requireAdmin();
    state.settings.requireAuthToView = requireAuthToView;
    await writeState(state);
    return { requireAuthToView };
  },

  async clearSampleGallery(): Promise<{ deletedPhotos: number; deletedAlbums: number }> {
    const state = await requireAdmin();
    const beforePhotos = state.photos.length;
    state.photos = state.photos.filter((p) => p.storageType !== 'sample');
    const deletedPhotos = beforePhotos - state.photos.length;

    const sampleAlbumIds = new Set([
      'alb-momen-hangat',
      'alb-perjalanan',
      'alb-senja-bali',
      'alb-catatan-privat',
    ]);
    const beforeAlbums = state.albums.length;
    state.albums = state.albums.filter(
      (a) => !sampleAlbumIds.has(a.id) || state.photos.some((p) => p.albumId === a.id)
    );
    const deletedAlbums = beforeAlbums - state.albums.length;
    state.settings.samplesCleared = true;
    await writeState(state);
    return { deletedPhotos, deletedAlbums };
  },

  async updateAdminGoogleBinding(email: string | null): Promise<{ adminGoogleEmail: string | null }> {
    const state = await requireAdmin();
    state.settings.adminGoogleEmail = email ? email.trim().toLowerCase() : null;
    await writeState(state);
    return { adminGoogleEmail: state.settings.adminGoogleEmail };
  },

  async fetchAlbums(parentId: string | null, fetchAll: boolean): Promise<AlbumItem[]> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (state.settings.requireAuthToView && !isAdmin && !fbUser) {
      throw new Error('Galeri bersifat privat. Silakan masuk terlebih dahulu.');
    }
    const filtered = state.albums.filter((a) => {
      if (a.deletedAt) return false;
      if (fetchAll) return true;
      return a.parentId === parentId;
    });
    return Promise.all(filtered.map((alb) => serializeAlbum(state, alb, isAdmin)));
  },

  async fetchBreadcrumbs(albumId: string | null): Promise<BreadcrumbItem[]> {
    if (!albumId) return [{ id: null, name: 'Semua Album' }];
    const state = await readState();
    const crumbs: BreadcrumbItem[] = [];
    let curr: string | null = albumId;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const alb = state.albums.find((a) => a.id === curr && !a.deletedAt);
      if (!alb) break;
      crumbs.unshift({ id: alb.id, name: alb.name });
      curr = alb.parentId;
    }
    return [{ id: null, name: 'Semua Album' }, ...crumbs];
  },

  async createAlbum(payload: {
    name: string;
    description?: string;
    parentId?: string | null;
    isPrivate?: boolean;
    accessCode?: string;
  }): Promise<AlbumItem> {
    const { state } = await requireContributorOrAdmin();
    const isAdmin = await isCurrentAdmin(state);
    const isPrivate = isAdmin ? Boolean(payload.isPrivate) : false;
    const accessCodeHash =
      isPrivate && payload.accessCode?.trim() ? await hashSecret(payload.accessCode.trim()) : null;

    const album: StoredAlbum = {
      id: makeId('alb'),
      name: payload.name.trim(),
      description: payload.description?.trim() || '',
      parentId: payload.parentId || null,
      isPrivate,
      accessCodeHash,
      coverPhotoId: null,
      driveFolderId: null,
      deletedAt: null,
      createdAt: new Date().toISOString(),
    };
    state.albums.unshift(album);
    await writeState(state);
    return serializeAlbum(state, album, isAdmin);
  },

  async updateAlbum(
    albumId: string,
    payload: {
      name?: string;
      description?: string;
      parentId?: string | null;
      coverPhotoId?: string | null;
      isPrivate?: boolean;
      accessCode?: string;
    }
  ): Promise<AlbumItem> {
    const state = await requireAdmin();
    const idx = state.albums.findIndex((a) => a.id === albumId);
    if (idx === -1) throw new Error('Album tidak ditemukan.');
    const curr = state.albums[idx];
    const nextPrivate = payload.isPrivate !== undefined ? payload.isPrivate : curr.isPrivate;
    const nextHash =
      payload.accessCode && payload.accessCode.trim()
        ? await hashSecret(payload.accessCode.trim())
        : nextPrivate
          ? curr.accessCodeHash
          : null;

    const nextParentId = payload.parentId !== undefined ? payload.parentId : curr.parentId;
    if (nextParentId === albumId) {
      throw new Error('Album tidak bisa menjadi induk bagi dirinya sendiri.');
    }
    if (nextParentId) {
      // Cycle check: ensure nextParentId is not a descendant of albumId
      let cursor: string | null = nextParentId;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor)) {
        if (cursor === albumId) {
          throw new Error('Tidak dapat memindahkan album ke dalam sub-albumnya sendiri.');
        }
        seen.add(cursor);
        cursor = state.albums.find((a) => a.id === cursor)?.parentId ?? null;
      }
    }

    state.albums[idx] = {
      ...curr,
      name: payload.name !== undefined ? payload.name.trim() : curr.name,
      description: payload.description !== undefined ? payload.description.trim() : curr.description,
      parentId: nextParentId,
      coverPhotoId: payload.coverPhotoId !== undefined ? payload.coverPhotoId : curr.coverPhotoId,
      isPrivate: nextPrivate,
      accessCodeHash: nextHash,
    };
    await writeState(state);
    return serializeAlbum(state, state.albums[idx], true);
  },

  async unlockAlbum(albumId: string, accessCode: string): Promise<{ albumToken?: string }> {
    const state = await readState();
    const album = state.albums.find((a) => a.id === albumId && !a.deletedAt);
    if (!album) throw new Error('Album tidak ditemukan.');
    if (!album.isPrivate || (await verifySecret(accessCode.trim(), album.accessCodeHash))) {
      memoryUnlockedAlbums.add(albumId);
      return { albumToken: `local-unlock-${albumId}` };
    }
    throw new Error('Kode akses album salah.');
  },

  async deleteAlbum(albumId: string): Promise<void> {
    const state = await requireAdmin();
    const target = state.albums.find((a) => a.id === albumId && !a.deletedAt);
    if (!target) throw new Error('Album tidak ditemukan.');
    const now = new Date().toISOString();
    // If target album is private, cascade soft-delete descendants and photos to prevent leaking private media to public root
    if (target.isPrivate) {
      const descendants = new Set<string>([albumId]);
      const queue = [albumId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const a of state.albums) {
          if (a.parentId === cur && !a.deletedAt && !descendants.has(a.id)) {
            descendants.add(a.id);
            queue.push(a.id);
          }
        }
      }
      state.albums = state.albums.map((a) => (descendants.has(a.id) ? { ...a, deletedAt: now } : a));
      state.photos = state.photos.map((p) =>
        p.albumId && descendants.has(p.albumId) && !p.deletedAt ? { ...p, deletedAt: now } : p
      );
    } else {
      state.albums = state.albums.map((a) => {
        if (a.id === albumId) return { ...a, deletedAt: now };
        if (a.parentId === albumId && !a.deletedAt) return { ...a, parentId: target.parentId };
        return a;
      });
      state.photos = state.photos.map((p) => (p.albumId === albumId ? { ...p, albumId: null } : p));
    }
    await writeState(state);
  },

  async getShowcase(): Promise<{ photos: PhotoItem[]; totalPhotos: number; totalAlbums: number }> {
    const state = await readState();
    const items = state.photos
      .filter((p) => !p.deletedAt && p.mediaType !== 'video' && hasAlbumAccess(state, p.albumId, false))
      .sort((a, b) => (b.takenAt || b.createdAt).localeCompare(a.takenAt || a.createdAt));

    const totalAlbums = state.albums.filter((a) => !a.deletedAt && !a.isPrivate).length;
    const photos = await Promise.all(
      items.slice(0, 12).map((p) => serializePhoto(state, p, null, { isAdmin: false, userId: null }))
    );

    return {
      photos,
      totalPhotos: items.length,
      totalAlbums,
    };
  },

  async fetchPhotos(options: {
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
  }): Promise<{ photos: PhotoItem[]; total: number; hasMore: boolean; nextOffset: number }> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (state.settings.requireAuthToView && !isAdmin && !fbUser) {
      throw new Error('Galeri bersifat privat. Silakan masuk terlebih dahulu.');
    }
    const favSet = fbUser ? new Set(state.userFavorites[fbUser.uid] || []) : null;

    let items = state.photos.filter((p) => {
      if (p.deletedAt) return false;
      if (!hasAlbumAccess(state, p.albumId, isAdmin)) return false;
      if (options.albumId && p.albumId !== options.albumId) return false;
      const isFav = favSet ? favSet.has(p.id) : p.isFavorite;
      if (options.favoritesOnly && !isFav) return false;
      if (options.mediaType && options.mediaType !== 'all' && p.mediaType !== options.mediaType) return false;
      if (options.syncStatus === 'synced' && !p.driveFileId) return false;
      if (options.syncStatus === 'unsynced' && p.driveFileId) return false;
      if (options.dateFrom && p.takenAt.slice(0, 10) < options.dateFrom) return false;
      if (options.dateTo && p.takenAt.slice(0, 10) > options.dateTo) return false;
      if (options.q) {
        const needle = options.q.toLowerCase();
        const albumName = p.albumId ? state.albums.find((a) => a.id === p.albumId)?.name || '' : '';
        const hit =
          p.title.toLowerCase().includes(needle) ||
          p.caption.toLowerCase().includes(needle) ||
          albumName.toLowerCase().includes(needle);
        if (!hit) return false;
      }
      return true;
    });

    items = items.sort((a, b) => {
      switch (options.sort) {
        case 'oldest':
          return a.takenAt.localeCompare(b.takenAt);
        case 'title_asc':
          return a.title.localeCompare(b.title);
        case 'size_desc':
          return b.fileSize - a.fileSize;
        case 'newest':
        default:
          return b.takenAt.localeCompare(a.takenAt);
      }
    });

    const total = items.length;
    const offset = Math.max(options.offset || 0, 0);
    const limit = Math.min(Math.max(options.limit || 48, 1), 200);
    const paged = items.slice(offset, offset + limit);
    const nextOffset = offset + paged.length;

    const viewer = { isAdmin, userId: fbUser?.uid ?? null };
    const serialized = await Promise.all(paged.map((p) => serializePhoto(state, p, favSet, viewer)));
    return {
      photos: serialized,
      total,
      hasMore: nextOffset < total,
      nextOffset,
    };
  },

  async uploadImageBlob(
    blob: Blob,
    fileName: string
  ): Promise<{
    storageKey: string;
    url: string;
    fileSize: number;
    mimeType: string;
    mediaType: 'image' | 'video';
  }> {
    await requireContributorOrAdmin();
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'media';
    const storageKey = `${Date.now()}-${safeName}`;
    await putObjectBlob(storageKey, blob);
    const url = await resolveStorageUrl('idb', storageKey);
    const mimeType = blob.type || 'image/jpeg';
    return {
      storageKey,
      url,
      fileSize: blob.size,
      mimeType,
      mediaType: mimeType.startsWith('video/') ? 'video' : 'image',
    };
  },

  async createPhotoRecord(payload: {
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
  }): Promise<PhotoItem> {
    const { state, userId } = await requireContributorOrAdmin();
    const isAdmin = await isCurrentAdmin(state);
    const now = new Date().toISOString();
    const record: StoredPhoto = {
      id: makeId('pho'),
      albumId: payload.albumId || null,
      title: payload.title.trim(),
      caption: payload.caption?.trim() || '',
      storageType: 'idb',
      storageKey: payload.storageKey,
      thumbKey: payload.thumbKey ?? null,
      mediaType: payload.mediaType || 'image',
      mimeType: payload.mimeType || 'image/jpeg',
      fileSize: payload.fileSize || 0,
      width: payload.width,
      height: payload.height,
      isFavorite: false,
      uploadedBy: userId || (isAdmin ? 'admin' : null),
      driveFileId: null,
      driveWebUrl: null,
      exif: payload.exif ?? null,
      deletedAt: null,
      takenAt: payload.takenAt || now,
      createdAt: now,
    };
    state.photos.unshift(record);
    await writeState(state);
    const fbUser = await getReadyFirebaseUser();
    const favSet = fbUser ? new Set(state.userFavorites[fbUser.uid] || []) : null;
    return serializePhoto(state, record, favSet, { isAdmin, userId: fbUser?.uid ?? null });
  },

  async updatePhotoMetadata(
    photoId: string,
    payload: {
      title?: string;
      caption?: string;
      takenAt?: string;
      albumId?: string | null;
    }
  ): Promise<PhotoItem> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (!isAdmin && !fbUser) {
      throw new Error('Silakan masuk terlebih dahulu untuk mengedit foto.');
    }
    const idx = state.photos.findIndex((p) => p.id === photoId && !p.deletedAt);
    if (idx === -1) throw new Error('Foto tidak ditemukan.');
    if (!isAdmin && (!state.photos[idx].uploadedBy || state.photos[idx].uploadedBy !== fbUser?.uid)) {
      throw new Error('Hanya pengunggah asli atau Admin yang dapat mengubah metadata foto ini.');
    }
    state.photos[idx] = {
      ...state.photos[idx],
      title: payload.title !== undefined ? payload.title.trim() : state.photos[idx].title,
      caption: payload.caption !== undefined ? payload.caption.trim() : state.photos[idx].caption,
      takenAt: payload.takenAt !== undefined ? payload.takenAt : state.photos[idx].takenAt,
      albumId: payload.albumId !== undefined ? payload.albumId : state.photos[idx].albumId,
    };
    await writeState(state);
    const favSet = fbUser ? new Set(state.userFavorites[fbUser.uid] || []) : null;
    return serializePhoto(state, state.photos[idx], favSet, { isAdmin, userId: fbUser?.uid ?? null });
  },

  async toggleFavoritePhoto(photoId: string): Promise<{ id: string; isFavorite: boolean }> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (!isAdmin && !fbUser) {
      throw new Error('Silakan masuk ke akun Anda terlebih dahulu untuk menandai favorit.');
    }
    const idx = state.photos.findIndex((p) => p.id === photoId && !p.deletedAt);
    if (idx === -1) throw new Error('Foto tidak ditemukan.');
    if (fbUser) {
      const list = new Set(state.userFavorites[fbUser.uid] || []);
      let next: boolean;
      if (list.has(photoId)) {
        list.delete(photoId);
        next = false;
      } else {
        list.add(photoId);
        next = true;
      }
      state.userFavorites[fbUser.uid] = Array.from(list);
      await writeState(state);
      return { id: photoId, isFavorite: next };
    }
    state.photos[idx].isFavorite = !state.photos[idx].isFavorite;
    await writeState(state);
    return { id: photoId, isFavorite: state.photos[idx].isFavorite };
  },

  async deletePhoto(photoId: string): Promise<void> {
    const state = await requireAdmin();
    const target = state.photos.find((p) => p.id === photoId && !p.deletedAt);
    if (!target) throw new Error('Foto tidak ditemukan.');
    const now = new Date().toISOString();
    state.photos = state.photos.map((p) => (p.id === photoId ? { ...p, deletedAt: now } : p));
    await writeState(state);
  },

  async batchMovePhotos(
    photoIds: string[],
    targetAlbumId: string | null
  ): Promise<{ movedCount: number; targetAlbumId: string | null }> {
    const state = await requireAdmin();
    const idSet = new Set(photoIds);
    let movedCount = 0;
    state.photos = state.photos.map((p) => {
      if (idSet.has(p.id) && !p.deletedAt) {
        movedCount += 1;
        return { ...p, albumId: targetAlbumId };
      }
      return p;
    });
    await writeState(state);
    return { movedCount, targetAlbumId };
  },

  async batchDeletePhotos(photoIds: string[]): Promise<{ deletedCount: number }> {
    const state = await requireAdmin();
    const idSet = new Set(photoIds);
    const now = new Date().toISOString();
    let deletedCount = 0;
    state.photos = state.photos.map((p) => {
      if (idSet.has(p.id) && !p.deletedAt) {
        deletedCount += 1;
        return { ...p, deletedAt: now };
      }
      return p;
    });
    await writeState(state);
    return { deletedCount };
  },

  async fetchTrash(): Promise<TrashSummary> {
    const state = await requireAdmin();
    const albums = await Promise.all(
      state.albums.filter((a) => Boolean(a.deletedAt)).map((a) => serializeAlbum(state, a, true))
    );
    const photos = await Promise.all(
      state.photos.filter((p) => Boolean(p.deletedAt)).map((p) => serializePhoto(state, p, null))
    );
    return { albums, photos };
  },

  async restoreFromTrash(payload: {
    albumIds?: string[];
    photoIds?: string[];
  }): Promise<{ restoredAlbums: number; restoredPhotos: number }> {
    const state = await requireAdmin();
    const albSet = new Set(payload.albumIds || []);
    const phoSet = new Set(payload.photoIds || []);
    let restoredAlbums = 0;
    let restoredPhotos = 0;
    state.albums = state.albums.map((a) => {
      if (albSet.has(a.id) && a.deletedAt) {
        restoredAlbums += 1;
        return { ...a, deletedAt: null };
      }
      return a;
    });
    state.photos = state.photos.map((p) => {
      if (phoSet.has(p.id) && p.deletedAt) {
        restoredPhotos += 1;
        return { ...p, deletedAt: null };
      }
      return p;
    });
    await writeState(state);
    return { restoredAlbums, restoredPhotos };
  },

  async purgeTrash(payload: {
    albumIds?: string[];
    photoIds?: string[];
    emptyAll?: boolean;
  }): Promise<{ purgedAlbums: number; purgedPhotos: number }> {
    const state = await requireAdmin();
    const albSet = new Set(payload.albumIds || []);
    const phoSet = new Set(payload.photoIds || []);
    const removeKeys: string[] = [];
    let purgedPhotos = 0;
    state.photos = state.photos.filter((p) => {
      const shouldPurge = Boolean(p.deletedAt) && (payload.emptyAll || phoSet.has(p.id));
      if (shouldPurge) {
        purgedPhotos += 1;
        if (p.storageType === 'idb') {
          removeKeys.push(p.storageKey);
          if (p.thumbKey) removeKeys.push(p.thumbKey);
        }
        return false;
      }
      return true;
    });
    let purgedAlbums = 0;
    state.albums = state.albums.filter((a) => {
      const shouldPurge = Boolean(a.deletedAt) && (payload.emptyAll || albSet.has(a.id));
      if (shouldPurge) {
        purgedAlbums += 1;
        return false;
      }
      return true;
    });
    await writeState(state);
    await Promise.all(removeKeys.map(deleteObjectBlob));
    return { purgedAlbums, purgedPhotos };
  },

  async exportGalleryBackup(): Promise<unknown> {
    const state = await requireAdmin();
    return {
      exportedAt: new Date().toISOString(),
      mode: 'browser-firebase-sync',
      albums: state.albums.map(({ accessCodeHash: _h, ...rest }) => rest),
      photos: state.photos,
    };
  },

  async createShareLink(payload: {
    albumId: string | null;
    mode: ShareMode;
    assignedRole?: ShareAssignedRole;
    title: string;
    expiresIn: ShareExpiryOption;
  }): Promise<ShareLinkItem> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (!isAdmin && !fbUser) {
      throw new Error('Silakan masuk ke akun Anda terlebih dahulu untuk membuat tautan berbagi.');
    }
    if (payload.albumId && !hasAlbumAccess(state, payload.albumId, isAdmin)) {
      throw new Error('Anda belum membuka akses ke album privat ini.');
    }
    const msMap = {
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000,
    };
    const expiresAt =
      payload.expiresIn === 'never' ? null : new Date(Date.now() + msMap[payload.expiresIn]).toISOString();
    const assignedRole: ShareAssignedRole =
      payload.assignedRole === 'admin' && isAdmin
        ? 'admin'
        : payload.assignedRole === 'viewer'
          ? 'viewer'
          : 'contributor';
    const link: StoredShareLink = {
      id: makeId('shr'),
      token: crypto.randomUUID().replace(/-/g, ''),
      albumId: payload.albumId,
      mode: payload.mode,
      assignedRole,
      createdBy: fbUser?.uid ?? null,
      title: payload.title.trim(),
      expiresAt,
      createdAt: new Date().toISOString(),
    };
    state.shareLinks.unshift(link);
    await writeState(state);
    const alb = link.albumId ? state.albums.find((a) => a.id === link.albumId) : undefined;
    return {
      ...link,
      assignedRole,
      albumName: alb?.name ?? null,
    };
  },

  async fetchShareLinks(): Promise<ShareLinkItem[]> {
    const state = await requireAdmin();
    return state.shareLinks.map((link) => ({
      ...link,
      assignedRole: link.assignedRole || 'contributor',
      albumName: link.albumId ? state.albums.find((a) => a.id === link.albumId)?.name ?? null : null,
    }));
  },

  async deleteShareLink(id: string): Promise<void> {
    const state = await requireAdmin();
    state.shareLinks = state.shareLinks.filter((l) => l.id !== id);
    await writeState(state);
  },

  async resolveShareLinkInfo(token: string): Promise<ShareInviteInfo> {
    const state = await readState();
    const share = state.shareLinks.find((l) => l.token === token);
    if (!share) {
      throw new Error('Tautan berbagi tidak ditemukan di peramban ini.');
    }
    if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
      throw new Error('Tautan berbagi telah kedaluwarsa.');
    }
    return {
      token: share.token,
      title: share.title,
      mode: share.mode,
      albumId: share.albumId,
      albumName: share.albumId ? state.albums.find((a) => a.id === share.albumId)?.name ?? null : null,
      assignedRole: share.assignedRole || 'contributor',
      expiresAt: share.expiresAt,
    };
  },

  async resolveShareLink(token: string): Promise<ResolvedShareView> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (!isAdmin && !fbUser) {
      throw new Error('Silakan daftar atau masuk akun terlebih dahulu untuk membuka tautan berbagi ini.');
    }
    const share = state.shareLinks.find((l) => l.token === token);
    if (!share) {
      throw new Error('Tautan berbagi tidak ditemukan di peramban ini.');
    }
    if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
      throw new Error('Tautan berbagi telah kedaluwarsa.');
    }
    let items: StoredPhoto[];
    if (share.albumId) {
      const allowedSet = new Set<string>();
      const queue = [share.albumId];
      while (queue.length > 0) {
        const id = queue.shift()!;
        if (allowedSet.has(id)) continue;
        const alb = state.albums.find((a) => a.id === id && !a.deletedAt);
        if (!alb) continue;
        if (id !== share.albumId && alb.isPrivate) continue;
        allowedSet.add(id);
        for (const child of state.albums) {
          if (child.parentId === id && !child.deletedAt) {
            queue.push(child.id);
          }
        }
      }
      items = state.photos.filter((p) => !p.deletedAt && p.albumId && allowedSet.has(p.albumId));
    } else {
      // Never leak unlocked-in-memory private albums via workspace-wide share links
      const isPublicAlbum = (albId: string | null): boolean => {
        if (!albId) return true;
        let cur: string | null = albId;
        const seen = new Set<string>();
        while (cur && !seen.has(cur)) {
          seen.add(cur);
          const a = state.albums.find((x) => x.id === cur && !x.deletedAt);
          if (!a || a.isPrivate) return false;
          cur = a.parentId;
        }
        return true;
      };
      items = state.photos.filter((p) => !p.deletedAt && isPublicAlbum(p.albumId));
    }
    const photos = await Promise.all(items.map((p) => serializePhoto(state, p, null)));
    return {
      token: share.token,
      title: share.title,
      mode: share.mode,
      albumId: share.albumId,
      albumName: share.albumId ? state.albums.find((a) => a.id === share.albumId)?.name ?? null : null,
      assignedRole: share.assignedRole || 'contributor',
      expiresAt: share.expiresAt,
      photos,
    };
  },

  async fetchDriveStatus(): Promise<{ driveStatus: DriveWorkspaceStatus }> {
    const state = await readState();
    const pendingAlbums = state.albums.filter((a) => !a.deletedAt && !a.driveFolderId).length;
    const pendingPhotos = state.photos.filter((p) => !p.deletedAt && !p.driveFileId).length;
    return {
      driveStatus: {
        connected: false,
        adminEmail: state.settings.adminGoogleEmail,
        rootFolderId: null,
        updatedAt: null,
        lastTwoWaySyncAt: null,
        lastSyncSummary: null,
        persistentAuth: false,
        pendingAlbums,
        pendingPhotos,
      },
    };
  },

  async fetchActivityLogs(options: {
    category?: ActivityCategory;
    limit?: number;
    offset?: number;
  }): Promise<{ logs: ActivityLogItem[]; total: number; hasMore: boolean }> {
    const state = await readState();
    const isAdmin = await isCurrentAdmin(state);
    const fbUser = await getReadyFirebaseUser();
    if (!isAdmin && !fbUser) {
      throw new Error('Silakan masuk terlebih dahulu untuk melihat log aktivitas.');
    }
    const category = options.category || 'all';
    const all = (state.activityLogs || []).filter((item) => {
      if (category === 'media') return item.entityType === 'photo';
      if (category === 'album') return item.entityType === 'album';
      if (category === 'drive') return item.entityType === 'drive' || item.source === 'drive';
      if (category === 'auth') return ['user', 'share', 'settings'].includes(item.entityType);
      return true;
    });
    const offset = Math.max(options.offset || 0, 0);
    const limit = Math.min(Math.max(options.limit || 50, 1), 150);
    const paged = all.slice(offset, offset + limit);
    return {
      logs: paged,
      total: all.length,
      hasMore: offset + paged.length < all.length,
    };
  },

  async syncTwoWayWorkspace(): Promise<{
    driveStatus: DriveWorkspaceStatus;
    syncResult: {
      foldersPulled: number;
      photosPulled: number;
      foldersPushed: number;
      photosPushed: number;
      itemsTrashed: number;
      updatedItems: number;
      errors: number;
    };
  }> {
    const { driveStatus } = await this.fetchDriveStatus();
    return {
      driveStatus,
      syncResult: {
        foldersPulled: 0,
        photosPulled: 0,
        foldersPushed: 0,
        photosPushed: 0,
        itemsTrashed: 0,
        updatedItems: 0,
        errors: 0,
      },
    };
  },

  async fetchWorkspaceUsers(): Promise<WorkspaceUserSummary[]> {
    return [];
  },

  async updateWorkspaceUserRole(_userId: string, _role: UserRole): Promise<AuthUser> {
    throw new Error('Manajemen peran workspace memerlukan server backend Node.js.');
  },

  async linkAlbumToDrive(albumId: string, driveFolderId: string | null): Promise<AlbumItem> {
    const state = await requireAdmin();
    const idx = state.albums.findIndex((a) => a.id === albumId);
    if (idx === -1) throw new Error('Album tidak ditemukan.');
    state.albums[idx].driveFolderId = driveFolderId;
    await writeState(state);
    return serializeAlbum(state, state.albums[idx], true);
  },

  async linkPhotoToDrive(
    photoId: string,
    driveFileId: string | null,
    driveWebUrl: string | null
  ): Promise<PhotoItem> {
    const state = await requireAdmin();
    const idx = state.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) throw new Error('Foto tidak ditemukan.');
    state.photos[idx].driveFileId = driveFileId;
    state.photos[idx].driveWebUrl = driveWebUrl;
    await writeState(state);
    return serializePhoto(state, state.photos[idx], null);
  },
};
