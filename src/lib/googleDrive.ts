import type { AlbumItem, PhotoItem } from '../types/gallery';
import {
  type AuthContextHeaders,
  createAlbum,
  createPhotoRecord,
  fetchPhotos,
  linkAlbumToDrive,
  linkPhotoToDrive,
  uploadImageBlob,
} from './api';
import { processMediaBeforeUpload } from './mediaUtils';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER_NAME = 'GALERI KAMERA';

let cachedRootFolderId: string | null = null;
const verifiedFolderCache = new Map<string, number>();
const FOLDER_VERIFY_TTL_MS = 2 * 60 * 1000;

class ClientDriveError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveJsonFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Google Drive API error (${res.status})`;
    throw new ClientDriveError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

async function verifyFolderExists(folderId: string, accessToken: string): Promise<boolean> {
  const cachedUntil = verifiedFolderCache.get(folderId);
  if (cachedUntil && Date.now() < cachedUntil) {
    return true;
  }
  try {
    const data = await driveJsonFetch<{ id: string; trashed?: boolean }>(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?fields=id,trashed`,
      accessToken
    );
    const alive = !data.trashed;
    if (alive) {
      verifiedFolderCache.set(folderId, Date.now() + FOLDER_VERIFY_TTL_MS);
    } else {
      verifiedFolderCache.delete(folderId);
    }
    return alive;
  } catch (err) {
    if (err instanceof ClientDriveError && (err.status === 401 || err.status === 403)) {
      throw err;
    }
    verifiedFolderCache.delete(folderId);
    return false;
  }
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
  accessToken: string
): Promise<string> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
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

export async function ensureRootGaleriKameraFolder(accessToken: string): Promise<string> {
  if (cachedRootFolderId) {
    const alive = await verifyFolderExists(cachedRootFolderId, accessToken);
    if (alive) return cachedRootFolderId;
    cachedRootFolderId = null;
  }
  const existingId = await findFolderByName(ROOT_FOLDER_NAME, null, accessToken);
  if (existingId) {
    cachedRootFolderId = existingId;
    return existingId;
  }
  const createdId = await createDriveFolder(ROOT_FOLDER_NAME, null, accessToken);
  cachedRootFolderId = createdId;
  return createdId;
}

export async function ensureAlbumDriveFolder(
  album: AlbumItem,
  allAlbums: AlbumItem[],
  accessToken: string,
  auth: AuthContextHeaders,
  visited = new Set<string>()
): Promise<string> {
  if (visited.has(album.id)) {
    return ensureRootGaleriKameraFolder(accessToken);
  }
  visited.add(album.id);

  if (album.driveFolderId) {
    const alive = await verifyFolderExists(album.driveFolderId, accessToken);
    if (alive) return album.driveFolderId;
  }

  let parentDriveId: string;
  if (album.parentId) {
    const parentAlbum = allAlbums.find((a) => a.id === album.parentId);
    if (parentAlbum) {
      parentDriveId = await ensureAlbumDriveFolder(parentAlbum, allAlbums, accessToken, auth, visited);
    } else {
      parentDriveId = await ensureRootGaleriKameraFolder(accessToken);
    }
  } else {
    parentDriveId = await ensureRootGaleriKameraFolder(accessToken);
  }

  const existingFolderId = await findFolderByName(album.name, parentDriveId, accessToken);
  const folderId = existingFolderId || (await createDriveFolder(album.name, parentDriveId, accessToken));

  await linkAlbumToDrive(album.id, folderId, auth).catch(() => {});
  album.driveFolderId = folderId;
  return folderId;
}

export async function uploadBlobToGoogleDrive(params: {
  blob: Blob;
  fileName: string;
  folderId: string;
  accessToken: string;
  description?: string;
}): Promise<{ id: string; webViewLink: string | null }> {
  const { blob, fileName, folderId, accessToken, description } = params;
  const metadata = {
    name: fileName,
    parents: [folderId],
    description: description || undefined,
  };

  const boundary = `galerikamera_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metaPart = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${blob.type || 'image/jpeg'}\r\n\r\n`,
    ],
    { type: 'text/plain' }
  );
  const closePart = new Blob([`\r\n--${boundary}--`], { type: 'text/plain' });
  const bodyBlob = new Blob([metaPart, blob, closePart]);

  const res = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Gagal mengunggah ke Google Drive (${res.status})`;
    throw new Error(msg);
  }

  const created = (await res.json()) as { id: string; webViewLink?: string };
  return {
    id: created.id,
    webViewLink: created.webViewLink || `https://drive.google.com/file/d/${created.id}/view`,
  };
}

export async function syncPhotoToGoogleDrive(params: {
  photo: PhotoItem;
  blob?: Blob;
  fileName?: string;
  allAlbums: AlbumItem[];
  accessToken: string;
  auth: AuthContextHeaders;
}): Promise<PhotoItem> {
  const { photo, allAlbums, accessToken, auth } = params;

  let targetFolderId: string;
  if (photo.albumId) {
    const album = allAlbums.find((a) => a.id === photo.albumId);
    if (album) {
      targetFolderId = await ensureAlbumDriveFolder(album, allAlbums, accessToken, auth);
    } else {
      targetFolderId = await ensureRootGaleriKameraFolder(accessToken);
    }
  } else {
    targetFolderId = await ensureRootGaleriKameraFolder(accessToken);
  }

  let uploadBlob = params.blob;
  if (!uploadBlob) {
    const resp = await fetch(photo.url);
    if (!resp.ok) {
      throw new Error(`Gagal membaca berkas foto "${photo.title}" untuk disinkronkan.`);
    }
    uploadBlob = await resp.blob();
  }

  const mime = (uploadBlob.type || photo.mimeType || '').toLowerCase();
  const ext = mime.includes('mp4')
    ? '.mp4'
    : mime.includes('webm')
      ? '.webm'
      : mime.includes('quicktime')
        ? '.mov'
        : mime.includes('png')
          ? '.png'
          : mime.includes('webp')
            ? '.webp'
            : mime.includes('gif')
              ? '.gif'
              : '.jpg';
  const safeBase = (photo.title || 'media').replace(/[^a-zA-Z0-9\s._-]/g, '').trim() || 'media';
  const finalName = params.fileName || (safeBase.includes('.') ? safeBase : `${safeBase}${ext}`);

  const uploaded = await uploadBlobToGoogleDrive({
    blob: uploadBlob,
    fileName: finalName,
    folderId: targetFolderId,
    accessToken,
    description: photo.caption || undefined,
  });

  const updated = await linkPhotoToDrive(photo.id, uploaded.id, uploaded.webViewLink, auth).catch(
    () => ({
      ...photo,
      driveFileId: uploaded.id,
      driveWebUrl: uploaded.webViewLink,
    })
  );
  return updated;
}

export async function moveDriveFileToAlbum(params: {
  fileId: string;
  targetAlbum: AlbumItem | null;
  allAlbums: AlbumItem[];
  accessToken: string;
  auth: AuthContextHeaders;
}): Promise<void> {
  const { fileId, targetAlbum, allAlbums, accessToken, auth } = params;
  const targetFolderId = targetAlbum
    ? await ensureAlbumDriveFolder(targetAlbum, allAlbums, accessToken, auth)
    : await ensureRootGaleriKameraFolder(accessToken);

  const meta = await driveJsonFetch<{ parents?: string[] }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=parents`,
    accessToken
  );
  const removeParents = (meta.parents || []).join(',');
  const query = new URLSearchParams({ addParents: targetFolderId });
  if (removeParents) {
    query.set('removeParents', removeParents);
  }

  await driveJsonFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${query.toString()}`,
    accessToken,
    { method: 'PATCH' }
  );
}

export async function trashDriveItem(fileOrFolderId: string, accessToken: string): Promise<void> {
  await driveJsonFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileOrFolderId)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

export async function syncAllUnsyncedToDrive(params: {
  allAlbums: AlbumItem[];
  photos: PhotoItem[];
  accessToken: string;
  auth: AuthContextHeaders;
  onProgress?: (label: string, done: number, total: number) => void;
}): Promise<{ foldersSynced: number; photosSynced: number }> {
  const { allAlbums, photos, accessToken, auth, onProgress } = params;
  const albumsToSync = allAlbums.filter((a) => !a.driveFolderId);
  const photosToSync = photos.filter((p) => !p.driveFileId);
  const total = albumsToSync.length + photosToSync.length;
  let done = 0;

  let foldersSynced = 0;
  for (const album of albumsToSync) {
    onProgress?.(`Membuat folder "${album.name}"...`, done, total);
    await ensureAlbumDriveFolder(album, allAlbums, accessToken, auth);
    foldersSynced++;
    done++;
  }

  let photosSynced = 0;
  for (const photo of photosToSync) {
    onProgress?.(`Mengunggah "${photo.title}"...`, done, total);
    await syncPhotoToGoogleDrive({ photo, allAlbums, accessToken, auth });
    photosSynced++;
    done++;
  }

  onProgress?.('Sinkronisasi selesai!', total, total);
  return { foldersSynced, photosSynced };
}

export interface DriveConnectionDiagnostic {
  ok: boolean;
  email: string | null;
  displayName: string | null;
  hasDriveScope: boolean;
  rootFolderId: string;
  usedBytes: number;
  limitBytes: number | null;
}

export async function testGoogleDriveConnection(
  accessToken: string
): Promise<DriveConnectionDiagnostic> {
  // 1. Verify OAuth token & granted scope via POST body (never URL query string)
  const tokenRes = await fetch('https://www.googleapis.com/oauth2/v3/tokeninfo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ access_token: accessToken }).toString(),
  });
  if (!tokenRes.ok) {
    throw new Error('Token Google Drive sudah kedaluwarsa atau tidak valid (401). Silakan masuk ulang.');
  }
  const tokenInfo = (await tokenRes.json()) as { scope?: string; email?: string };
  const scopes = (tokenInfo.scope || '').split(/\s+/);
  const hasDriveScope =
    scopes.includes('https://www.googleapis.com/auth/drive.file') ||
    scopes.includes('https://www.googleapis.com/auth/drive');

  if (!hasDriveScope) {
    throw new Error(
      'Izin Google Drive (drive.file) belum dicentang saat login. Putuskan akun lalu masuk ulang dan centang izin Google Drive.'
    );
  }

  // 2. Verify Google Drive API is enabled and reachable
  const aboutRes = await fetch(
    `${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress),storageQuota(limit,usage)`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!aboutRes.ok) {
    const errBody = await aboutRes.json().catch(() => ({}));
    const rawMsg =
      (errBody as { error?: { message?: string } }).error?.message ||
      `Google Drive API error (${aboutRes.status})`;
    if (
      aboutRes.status === 403 &&
      (rawMsg.toLowerCase().includes('not been used') ||
        rawMsg.toLowerCase().includes('disabled') ||
        rawMsg.toLowerCase().includes('accessnotconfigured'))
    ) {
      throw new Error(
        'Google Drive API belum diaktifkan di Google Cloud Console untuk project Firebase ini. Aktifkan "Google Drive API" di APIs & Services → Library.'
      );
    }
    throw new Error(rawMsg);
  }

  const about = (await aboutRes.json()) as {
    user?: { displayName?: string; emailAddress?: string };
    storageQuota?: { limit?: string; usage?: string };
  };

  // 3. Ensure root GALERI KAMERA folder is accessible/created
  const rootFolderId = await ensureRootGaleriKameraFolder(accessToken);

  return {
    ok: true,
    email: about.user?.emailAddress || tokenInfo.email || null,
    displayName: about.user?.displayName || null,
    hasDriveScope,
    rootFolderId,
    usedBytes: Number(about.storageQuota?.usage || 0),
    limitBytes: about.storageQuota?.limit ? Number(about.storageQuota.limit) : null,
  };
}

export function clearDriveFolderCache(): void {
  cachedRootFolderId = null;
  verifiedFolderCache.clear();
}

interface DriveListedFile {
  id: string;
  name: string;
  mimeType: string;
  description?: string;
  webViewLink?: string;
  createdTime?: string;
}

async function listDriveFolderChildren(
  folderId: string,
  accessToken: string
): Promise<DriveListedFile[]> {
  const items: DriveListedFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,description,webViewLink,createdTime)',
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

export async function importFromGoogleDrive(params: {
  allAlbums: AlbumItem[];
  existingPhotos: PhotoItem[];
  accessToken: string;
  auth: AuthContextHeaders;
  onProgress?: (label: string, done: number, total: number) => void;
}): Promise<{ albumsImported: number; photosImported: number }> {
  const { allAlbums, existingPhotos, accessToken, auth, onProgress } = params;
  const rootId = await ensureRootGaleriKameraFolder(accessToken);
  const albumsCopy = allAlbums.map((a) => ({ ...a }));

  // Fetch all existing photos across pages to avoid duplicate imports even for large galleries (>200 items)
  const existingDriveIds = new Set(existingPhotos.map((p) => p.driveFileId).filter(Boolean));
  try {
    let offset = 0;
    let hasMore = true;
    while (hasMore && offset < 5000) {
      const page = await fetchPhotos({ limit: 200, offset }, auth);
      for (const p of page.photos) {
        if (p.driveFileId) existingDriveIds.add(p.driveFileId);
      }
      hasMore = page.hasMore && page.photos.length > 0;
      offset = page.nextOffset;
    }
  } catch {
    // Fallback to existingPhotos already added above
  }

  let albumsImported = 0;
  let photosImported = 0;

  interface QueueFolder {
    driveFolderId: string;
    localAlbumId: string | null;
  }

  const folderQueue: QueueFolder[] = [{ driveFolderId: rootId, localAlbumId: null }];
  const mediaQueue: Array<{ file: DriveListedFile; localAlbumId: string | null }> = [];

  onProgress?.('Memindai folder GALERI KAMERA di Google Drive...', 0, 1);

  while (folderQueue.length > 0) {
    const current = folderQueue.shift()!;
    const children = await listDriveFolderChildren(current.driveFolderId, accessToken);
    for (const item of children) {
      if (item.mimeType === 'application/vnd.google-apps.folder') {
        let matched = albumsCopy.find(
          (a) =>
            a.driveFolderId === item.id ||
            (a.parentId === current.localAlbumId && a.name.toLowerCase() === item.name.toLowerCase())
        );
        if (!matched) {
          matched = await createAlbum(
            {
              name: item.name,
              description: item.description || '',
              parentId: current.localAlbumId,
            },
            auth
          );
          await linkAlbumToDrive(matched.id, item.id, auth).catch(() => {});
          matched.driveFolderId = item.id;
          albumsCopy.push(matched);
          albumsImported++;
        } else if (!matched.driveFolderId) {
          await linkAlbumToDrive(matched.id, item.id, auth).catch(() => {});
          matched.driveFolderId = item.id;
        }
        folderQueue.push({ driveFolderId: item.id, localAlbumId: matched.id });
      } else if (item.mimeType.startsWith('image/') || item.mimeType.startsWith('video/')) {
        if (!existingDriveIds.has(item.id)) {
          mediaQueue.push({ file: item, localAlbumId: current.localAlbumId });
        }
      }
    }
  }

  const total = mediaQueue.length;
  for (let i = 0; i < mediaQueue.length; i++) {
    const { file, localAlbumId } = mediaQueue[i];
    onProgress?.(`Mengimpor "${file.name}" (${i + 1}/${total})...`, i, total);

    const mediaRes = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!mediaRes.ok) continue;

    const rawBlob = await mediaRes.blob();
    const typedBlob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: file.mimeType });
    const processed = await processMediaBeforeUpload(typedBlob);

    const mainUpload = await uploadImageBlob(processed.uploadBlob, file.name, auth);
    let thumbKey: string | null = null;
    if (processed.thumbBlob) {
      const thumbUpload = await uploadImageBlob(processed.thumbBlob, `thumb-${file.name}.webp`, auth).catch(
        () => null
      );
      thumbKey = thumbUpload?.storageKey ?? null;
    }

    const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || file.name;
    const created = await createPhotoRecord(
      {
        albumId: localAlbumId,
        title: baseTitle,
        caption: file.description || '',
        storageKey: mainUpload.storageKey,
        thumbKey,
        mediaType: processed.mediaType,
        mimeType: mainUpload.mimeType,
        fileSize: mainUpload.fileSize,
        width: processed.width,
        height: processed.height,
        takenAt: processed.exif?.dateTimeOriginal || file.createdTime || undefined,
        exif: processed.exif,
      },
      auth
    );

    await linkPhotoToDrive(
      created.id,
      file.id,
      file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
      auth
    ).catch(() => {});

    photosImported++;
  }

  onProgress?.('Impor dari Google Drive selesai!', total, total);
  return { albumsImported, photosImported };
}
