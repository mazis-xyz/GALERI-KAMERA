import type { User } from 'firebase/auth';
import {
  Cloud,
  FolderPlus,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type AuthContextHeaders,
  createAlbum,
  createPhotoRecord,
  loginAdmin,
  loginAdminWithGoogleIdToken,
  setupAdminPin,
  unlockAlbum,
  uploadImageBlob,
} from '../lib/api';
import { googleSignIn } from '../lib/googleAuth';
import { ensureAlbumDriveFolder, syncPhotoToGoogleDrive } from '../lib/googleDrive';
import { processMediaBeforeUpload } from '../lib/mediaUtils';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AlbumItem, DriveWorkspaceStatus, PhotoItem } from '../types/gallery';
import { SearchableAlbumSelect } from './SearchableAlbumSelect';

// 1. Admin Login & First-Run Setup Modal
interface AdminLoginModalProps {
  isOpen: boolean;
  needsSetup?: boolean;
  googleUser?: User | null;
  onGoogleSignedIn?: (user: User, accessToken: string) => void;
  onClose: () => void;
  onSuccess: (token: string) => void;
}

export function AdminLoginModal({
  isOpen,
  needsSetup = false,
  googleUser,
  onGoogleSignedIn,
  onClose,
  onSuccess,
}: AdminLoginModalProps) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [setupMode, setSetupMode] = useState(needsSetup);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setSetupMode(needsSetup);
      setError(null);
      setPin('');
      setConfirmPin('');
    }
  }, [isOpen, needsSetup]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (setupMode) {
      if (pin.trim().length < 4) {
        setError('PIN Admin minimal 4 karakter.');
        return;
      }
      if (pin !== confirmPin) {
        setError('Konfirmasi PIN Admin tidak cocok.');
        return;
      }
    }

    setLoading(true);
    try {
      const res = setupMode ? await setupAdminPin(pin.trim()) : await loginAdmin(pin.trim());
      setPin('');
      setConfirmPin('');
      onSuccess(res.token);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PIN salah.';
      if (message.toLowerCase().includes('belum diatur')) {
        setSetupMode(true);
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setGoogleLoading(true);
    setError(null);
    try {
      let user = googleUser;
      if (!user) {
        const res = await googleSignIn({ includeDriveScope: true });
        user = res.user;
        if (res.accessToken) {
          onGoogleSignedIn?.(res.user, res.accessToken);
        }
      }
      const idToken = await user.getIdToken();
      const loginRes = await loginAdminWithGoogleIdToken(idToken);
      onSuccess(loginRes.token);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Akun Google ini belum ditautkan sebagai Admin. Masuk dengan PIN untuk menautkannya.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={setupMode ? 'Buat PIN Admin' : 'Masuk Mode Admin'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full sm:max-w-sm max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {setupMode ? 'Buat PIN Admin' : 'Mode Admin'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-stone-500 dark:text-neutral-400 mb-3">
          {setupMode
            ? 'Belum ada PIN Admin yang dikonfigurasi. Buat PIN Admin pertama kali untuk mengamankan pengelolaan galeri Anda.'
            : 'Masukkan PIN Admin untuk mengelola album & media, atau gunakan akun Google pemilik terdaftar.'}
        </p>
        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder={setupMode ? 'PIN Admin baru (min. 4 karakter)' : 'Masukkan PIN Admin'}
            autoFocus
            required
            minLength={4}
            className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
          />
          {setupMode && (
            <input
              type="password"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              placeholder="Konfirmasi PIN Admin baru"
              required
              minLength={4}
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          )}
          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {setupMode ? 'Simpan & Aktifkan Mode Admin' : 'Masuk dengan PIN'}
          </button>
        </form>

        <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-stone-400">
          <span className="h-px flex-1 bg-stone-200 dark:bg-neutral-800" />
          <span>atau</span>
          <span className="h-px flex-1 bg-stone-200 dark:bg-neutral-800" />
        </div>

        <button
          type="button"
          disabled={loading || googleLoading}
          onClick={handleGoogleAdminLogin}
          className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 text-xs font-semibold text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 disabled:opacity-60"
        >
          {googleLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>
            {googleUser?.email
              ? `Masuk Admin via ${googleUser.email}`
              : 'Masuk Admin dengan Google Terdaftar'}
          </span>
        </button>
      </div>
    </div>
  );
}

// 2. Unlock Private Album Modal
interface UnlockAlbumModalProps {
  album: AlbumItem | null;
  onClose: () => void;
  onUnlocked: (albumId: string, token: string) => void;
}

export function UnlockAlbumModal({ album, onClose, onUnlocked }: UnlockAlbumModalProps) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(album));

  if (!album) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await unlockAlbum(album.id, code);
      setCode('');
      onUnlocked(album.id, res.albumToken || '');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kode akses salah.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm">
      <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-amber-500" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Buka Album Privat</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-stone-500 dark:text-neutral-400 mb-3">
          Album <span className="font-semibold text-stone-800 dark:text-stone-200">{album.name}</span> dilindungi kode akses.
        </p>
        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Masukkan kode akses"
            autoFocus
            required
            className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Buka Kunci
          </button>
        </form>
      </div>
    </div>
  );
}

// 3. Create Album Modal
interface CreateAlbumModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  parentId: string | null;
  parentName: string | null;
  allAlbums?: AlbumItem[];
  auth: AuthContextHeaders;
  googleAccessToken?: string | null;
  driveAutoSync?: boolean;
  workspaceDriveStatus?: DriveWorkspaceStatus | null;
  onOpenGoogleDrive?: () => void;
  onDriveAuthExpired?: () => void;
  onClose: () => void;
  onCreated: (album: AlbumItem, meta?: { driveSynced: boolean; driveError?: string }) => void;
}

export function CreateAlbumModal({
  isOpen,
  isAdmin = true,
  parentId,
  parentName,
  allAlbums = [],
  auth,
  googleAccessToken,
  driveAutoSync = true,
  workspaceDriveStatus,
  onOpenGoogleDrive,
  onDriveAuthExpired,
  onClose,
  onCreated,
}: CreateAlbumModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedParentId, setSelectedParentId] = useState<string>(parentId || '');
  const [isPrivate, setIsPrivate] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const canClientDriveSync = Boolean(isAdmin && googleAccessToken);
  const [syncToDrive, setSyncToDrive] = useState(Boolean(canClientDriveSync && driveAutoSync));
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setSelectedParentId(parentId || '');
      setSyncToDrive(Boolean(canClientDriveSync && driveAutoSync));
      setNotice(null);
      setError(null);
    }
  }, [isOpen, parentId, canClientDriveSync, driveAutoSync]);

  if (!isOpen) return null;

  const selectedParentLabel = selectedParentId
    ? allAlbums.find((a) => a.id === selectedParentId)?.name || parentName
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createAlbum(
        { name, description, parentId: selectedParentId || null, isPrivate, accessCode },
        auth
      );
      let driveSynced = Boolean(created.driveFolderId);
      let driveError: string | undefined;

      if (!created.driveFolderId && syncToDrive && canClientDriveSync && googleAccessToken) {
        try {
          const folderId = await ensureAlbumDriveFolder(
            created,
            [...allAlbums, created],
            googleAccessToken,
            auth
          );
          created.driveFolderId = folderId;
          driveSynced = true;
        } catch (driveErr) {
          const msg = driveErr instanceof Error ? driveErr.message : 'Gagal membuat folder Google Drive.';
          if (msg.toLowerCase().includes('auth') || msg.includes('401') || msg.toLowerCase().includes('credential')) {
            onDriveAuthExpired?.();
          }
          driveError = msg;
        }
      }

      setName('');
      setDescription('');
      setIsPrivate(false);
      setAccessCode('');
      onCreated(created, { driveSynced, driveError });
      setNotice(
        driveSynced
          ? `Album "${created.name}" berhasil dibuat & disimpan ke Google Drive.`
          : `Album "${created.name}" berhasil dibuat.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat album.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm">
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Buat Album Baru</h2>
              {selectedParentLabel && (
                <p className="text-[11px] text-stone-500">Di dalam: {selectedParentLabel}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">Nama Album</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Misal: Liburan Bali 2026"
              required
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          {allAlbums.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Lokasi Album Induk (Ketik &amp; Enter)
              </label>
              <SearchableAlbumSelect
                albums={allAlbums}
                value={selectedParentId}
                onChange={setSelectedParentId}
                rootLabel="Root (Galeri Utama)"
                ariaLabel="Pilih album induk"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">Deskripsi (Opsional)</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Catatan singkat tentang album ini..."
              className="w-full rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          {isAdmin && (
            <>
              <label className="flex items-center gap-2.5 rounded-xl border border-stone-200 dark:border-neutral-800 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                />
                <Lock className="w-4 h-4 text-amber-500 shrink-0" />
                <div>
                  <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">Kunci sebagai Album Privat</span>
                  <span className="block text-[11px] text-stone-500">Hanya bisa dibuka dengan kode akses khusus.</span>
                </div>
              </label>
              {isPrivate && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">Kode Akses</label>
                  <input
                    type="password"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Minimal 3 karakter"
                    minLength={3}
                    required
                    className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}
            </>
          )}
          {canClientDriveSync ? (
            <label className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToDrive}
                onChange={(e) => setSyncToDrive(e.target.checked)}
                className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
              />
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">
                  Buat folder otomatis di Google Drive
                </span>
                <span className="block text-[11px] text-stone-500 dark:text-neutral-400">
                  Disimpan ke folder GALERI KAMERA/{selectedParentLabel ? `${selectedParentLabel}/` : ''}{name || 'Album'}
                </span>
              </div>
            </label>
          ) : workspaceDriveStatus?.connected ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 p-3">
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">
                  Tersimpan otomatis ke Google Drive Admin
                </span>
                <span className="block text-[11px] text-stone-500 dark:text-neutral-400">
                  Folder album otomatis dibuat di Drive ({workspaceDriveStatus.adminEmail || 'Admin Workspace'}).
                </span>
              </div>
            </div>
          ) : (
            onOpenGoogleDrive && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 px-3 py-2.5 text-[11px] text-stone-600 dark:text-neutral-400">
                <span className="flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <span>Ingin album langsung masuk ke Google Drive?</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenGoogleDrive();
                  }}
                  className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                >
                  Hubungkan
                </button>
              </div>
            )
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Simpan Album
          </button>
        </form>
      </div>
    </div>
  );
}

// 4. Upload Photo & Video Modal
interface UploadPhotoModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  defaultAlbumId: string | null;
  initialFiles?: File[];
  allAlbums: AlbumItem[];
  auth: AuthContextHeaders;
  googleAccessToken?: string | null;
  driveAutoSync?: boolean;
  workspaceDriveStatus?: DriveWorkspaceStatus | null;
  onOpenGoogleDrive?: () => void;
  onDriveAuthExpired?: () => void;
  onClose: () => void;
  onUploaded: (photos: PhotoItem[], meta?: { driveSyncedCount: number; driveError?: string }) => void;
}

export function UploadPhotoModal({
  isOpen,
  isAdmin = false,
  defaultAlbumId,
  initialFiles,
  allAlbums,
  auth,
  googleAccessToken,
  driveAutoSync = true,
  workspaceDriveStatus,
  onOpenGoogleDrive,
  onDriveAuthExpired,
  onClose,
  onUploaded,
}: UploadPhotoModalProps) {
  const canClientDriveSync = Boolean((isAdmin || auth.adminToken) && googleAccessToken);
  const [files, setFiles] = useState<File[]>([]);
  const [albumId, setAlbumId] = useState<string>(defaultAlbumId || '');
  const [caption, setCaption] = useState('');
  const [takenDate, setTakenDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dateTouched, setDateTouched] = useState(false);
  const [compressLargeImages, setCompressLargeImages] = useState(true);
  const [syncToDrive, setSyncToDrive] = useState(Boolean(canClientDriveSync && driveAutoSync));
  const [uploading, setUploading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setAlbumId(defaultAlbumId || '');
      setSyncToDrive(Boolean(canClientDriveSync && driveAutoSync));
      setDateTouched(false);
      setError(null);
      if (initialFiles && initialFiles.length > 0) {
        setFiles(initialFiles);
      }
    } else {
      setFiles([]);
    }
  }, [isOpen, defaultAlbumId, canClientDriveSync, driveAutoSync, initialFiles]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) {
      setError('Pilih minimal 1 berkas foto atau video.');
      return;
    }
    setUploading(true);
    setError(null);
    const createdList: PhotoItem[] = [];
    let driveSyncedCount = 0;
    let driveError: string | undefined;
    const albumsSnapshot = allAlbums.map((a) => ({ ...a }));

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const isVideo = file.type.startsWith('video/');
        const maxBytes = isVideo ? 45 * 1024 * 1024 : 15 * 1024 * 1024;
        if (file.size > maxBytes) {
          throw new Error(
            `"${file.name}" melebihi batas ukuran (${isVideo ? '45 MB untuk video' : '15 MB untuk gambar'}).`
          );
        }
        setProgressText(`Memproses ${i + 1} / ${files.length} (EXIF & Thumbnail)...`);
        const processed = await processMediaBeforeUpload(file, { compressLargeImages });

        setProgressText(`Mengunggah ${i + 1} / ${files.length}...`);
        const uploaded = await uploadImageBlob(processed.uploadBlob, file.name, auth);

        let thumbKey: string | null = null;
        if (processed.thumbBlob) {
          const thumbUp = await uploadImageBlob(
            processed.thumbBlob,
            `thumb-${file.name}.webp`,
            auth
          ).catch(() => null);
          thumbKey = thumbUp?.storageKey ?? null;
        }

        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `Media ${i + 1}`;
        const effectiveTakenAt = dateTouched && takenDate
          ? new Date(`${takenDate}T12:00:00`).toISOString()
          : processed.exif?.dateTimeOriginal || (takenDate ? new Date(`${takenDate}T12:00:00`).toISOString() : undefined);

        let photo = await createPhotoRecord(
          {
            albumId: albumId || null,
            title: baseTitle,
            caption: caption.trim(),
            storageKey: uploaded.storageKey,
            thumbKey,
            mediaType: processed.mediaType,
            mimeType: uploaded.mimeType,
            fileSize: uploaded.fileSize,
            width: processed.width,
            height: processed.height,
            takenAt: effectiveTakenAt,
            exif: processed.exif,
          },
          auth
        );

        if (photo.driveFileId) {
          driveSyncedCount++;
        } else if (syncToDrive && canClientDriveSync && googleAccessToken && !driveError) {
          try {
            setProgressText(`Menyimpan ${i + 1} / ${files.length} ke Google Drive...`);
            photo = await syncPhotoToGoogleDrive({
              photo,
              blob: processed.uploadBlob,
              fileName: file.name,
              allAlbums: albumsSnapshot,
              accessToken: googleAccessToken,
              auth,
            });
            driveSyncedCount++;
          } catch (driveErr) {
            const msg = driveErr instanceof Error ? driveErr.message : 'Gagal menyinkronkan ke Google Drive.';
            if (msg.toLowerCase().includes('auth') || msg.includes('401') || msg.toLowerCase().includes('credential')) {
              onDriveAuthExpired?.();
            }
            driveError = msg;
          }
        }

        createdList.push(photo);
      }
      setFiles([]);
      setCaption('');
      onUploaded(createdList, { driveSyncedCount, driveError });
      onClose();
    } catch (err) {
      if (createdList.length > 0) {
        onUploaded(createdList, { driveSyncedCount, driveError });
        setFiles((prev) => prev.slice(createdList.length));
      }
      setError(
        err instanceof Error
          ? createdList.length > 0
            ? `${createdList.length} media berhasil diunggah, namun berhenti pada item berikutnya: ${err.message}`
            : err.message
          : 'Gagal mengunggah berkas.'
      );
    } finally {
      setUploading(false);
      setProgressText('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unggah Foto dan Video"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !uploading) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Unggah Foto & Video</h2>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 p-5 text-center cursor-pointer hover:border-indigo-400 transition-colors">
            <Upload className="w-7 h-7 text-indigo-500 mb-2" />
            <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
              {files.length > 0 ? `${files.length} berkas siap diunggah` : 'Pilih foto atau video (bisa banyak / drag & drop)'}
            </span>
            <span className="mt-0.5 text-[11px] text-stone-500">JPG, PNG, WebP, GIF (15 MB) · MP4, WebM, MOV (45 MB)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="hidden"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Album Tujuan (Ketik &amp; Enter)
              </label>
              <SearchableAlbumSelect
                albums={allAlbums}
                value={albumId}
                onChange={setAlbumId}
                rootLabel="Galeri Utama"
                ariaLabel="Pilih album tujuan upload"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Tanggal {!dateTouched && '(Auto EXIF)'}
              </label>
              <input
                type="date"
                value={takenDate}
                onChange={(e) => {
                  setTakenDate(e.target.value);
                  setDateTouched(true);
                }}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">Keterangan (Opsional)</label>
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Ceritakan singkat momen ini..."
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100"
            />
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-stone-200 dark:border-neutral-800 px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={compressLargeImages}
              onChange={(e) => setCompressLargeImages(e.target.checked)}
              className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
            />
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="text-[11px] font-medium text-stone-700 dark:text-stone-300">
              Optimalkan foto besar (&gt;3.5 MB) & buat thumbnail WebP otomatis
            </span>
          </label>

          {canClientDriveSync ? (
            <label className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToDrive}
                onChange={(e) => setSyncToDrive(e.target.checked)}
                className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
              />
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-medium text-stone-800 dark:text-stone-200">
                Otomatis simpan ke Google Drive
              </span>
            </label>
          ) : workspaceDriveStatus?.connected ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 px-3 py-2.5">
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-medium text-stone-800 dark:text-stone-200">
                Auto-simpan ke Google Drive Admin ({workspaceDriveStatus.adminEmail || 'Workspace Aktif'})
              </span>
            </div>
          ) : (
            onOpenGoogleDrive && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 px-3 py-2 text-[11px] text-stone-600 dark:text-neutral-400">
                <span className="flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <span>Unggah langsung ke Google Drive?</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenGoogleDrive();
                  }}
                  className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                >
                  Hubungkan
                </button>
              </div>
            )
          )}

          <button
            type="submit"
            disabled={uploading || files.length === 0}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
            {uploading ? progressText : 'Unggah Sekarang'}
          </button>
        </form>
      </div>
    </div>
  );
}
