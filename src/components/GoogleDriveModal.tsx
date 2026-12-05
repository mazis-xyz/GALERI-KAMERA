import type { User } from 'firebase/auth';
import {
  Activity,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  Database,
  ExternalLink,
  FolderSync,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { type AuthContextHeaders, startServerDriveOAuth, type TwoWaySyncResult } from '../lib/api';
import { firebaseConfig } from '../lib/firebase';
import { googleSignOut, isGoogleTokenNearExpiry, refreshGoogleDriveSession } from '../lib/googleAuth';
import {
  clearDriveFolderCache,
  type DriveConnectionDiagnostic,
  importFromGoogleDrive,
  syncAllUnsyncedToDrive,
  testGoogleDriveConnection,
} from '../lib/googleDrive';
import { formatFileSize } from '../lib/mediaUtils';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AlbumItem, DriveWorkspaceStatus, PhotoItem } from '../types/gallery';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  canOpenAdminLogin?: boolean;
  googleUser: User | null;
  googleAccessToken: string | null;
  autoSyncEnabled: boolean;
  workspaceDriveStatus?: DriveWorkspaceStatus | null;
  allAlbums: AlbumItem[];
  photos: PhotoItem[];
  auth: AuthContextHeaders;
  onRequireAdmin: () => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onGoogleSignedIn: (user: User, accessToken: string) => void;
  onGoogleSignedOut: () => void;
  onDisconnectWorkspaceBridge?: () => Promise<void> | void;
  onAuthTokenExpired: () => void;
  onSyncPendingWorkspace?: () => Promise<{ foldersSynced: number; photosSynced: number } | null>;
  onSyncTwoWay?: () => Promise<TwoWaySyncResult | null>;
  onSyncComplete: () => Promise<void> | void;
  onClose: () => void;
}

export function GoogleDriveModal({
  isOpen,
  isAdmin,
  canOpenAdminLogin = false,
  googleUser,
  googleAccessToken,
  autoSyncEnabled,
  workspaceDriveStatus,
  allAlbums,
  photos,
  auth,
  onRequireAdmin,
  onToggleAutoSync,
  onGoogleSignedIn,
  onGoogleSignedOut,
  onDisconnectWorkspaceBridge,
  onAuthTokenExpired,
  onSyncPendingWorkspace,
  onSyncTwoWay,
  onSyncComplete,
  onClose,
}: GoogleDriveModalProps) {
  const [syncing, setSyncing] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DriveConnectionDiagnostic | null>(null);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isConnected = Boolean(googleUser && googleAccessToken);
  const isWorkspaceConnected = Boolean(workspaceDriveStatus?.connected);
  const canUseSharedSync = Boolean(isWorkspaceConnected && (auth.adminToken || auth.userToken || isAdmin));

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setStatusMessage(null);
      return;
    }
    if (!googleAccessToken) {
      setDiagnostic(null);
    }
  }, [isOpen, googleAccessToken]);

  if (!isOpen) return null;

  const syncedAlbumCount = allAlbums.filter((a) => Boolean(a.driveFolderId)).length;
  const syncedPhotoCount = photos.filter((p) => Boolean(p.driveFileId)).length;
  const pendingAlbumCount =
    workspaceDriveStatus && workspaceDriveStatus.pendingAlbums >= 0
      ? workspaceDriveStatus.pendingAlbums
      : allAlbums.length - syncedAlbumCount;
  const pendingPhotoCount =
    workspaceDriveStatus && workspaceDriveStatus.pendingPhotos >= 0
      ? workspaceDriveStatus.pendingPhotos
      : photos.length - syncedPhotoCount;

  const formatSyncTime = (iso?: string | null) => {
    if (!iso) return null;
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const handleErrorMsg = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    const lower = msg.toLowerCase();
    if (
      lower.includes('kedaluwarsa') ||
      lower.includes('401') ||
      lower.includes('invalid credentials') ||
      lower.includes('insufficient authentication scopes')
    ) {
      onAuthTokenExpired();
      setError('Sesi atau izin Google Drive berakhir/kurang lengkap. Silakan masuk ulang dan centang izin Google Drive.');
    } else {
      setError(msg);
    }
  };

  const handleTestConnection = async () => {
    if (!googleAccessToken) return;
    setTestingConn(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await testGoogleDriveConnection(googleAccessToken);
      setDiagnostic(res);
      setStatusMessage(
        `Koneksi Google Drive aktif (${res.email || 'Akun terhubung'}). Folder "GALERI KAMERA" siap digunakan.`
      );
    } catch (err) {
      setDiagnostic(null);
      handleErrorMsg(err, 'Gagal memverifikasi koneksi Google Drive.');
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncAll = async () => {
    if (!googleAccessToken) return;
    if (!(isAdmin ?? Boolean(auth.adminToken))) {
      onRequireAdmin();
      return;
    }
    setSyncing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const result = await syncAllUnsyncedToDrive({
        allAlbums: allAlbums.map((a) => ({ ...a })),
        photos,
        accessToken: googleAccessToken,
        auth,
        onProgress: (label, done, total) => setProgress({ label, done, total }),
      });
      await onSyncComplete();
      if (result.foldersSynced === 0 && result.photosSynced === 0) {
        setStatusMessage('Semua album dan foto di tampilan ini sudah tersinkron di Google Drive.');
      } else {
        setStatusMessage(
          `Sinkronisasi selesai: ${result.foldersSynced} folder album dan ${result.photosSynced} foto berhasil dikirim ke Google Drive.`
        );
      }
    } catch (err) {
      handleErrorMsg(err, 'Gagal menyinkronkan ke Google Drive.');
    } finally {
      setSyncing(false);
      setProgress(null);
    }
  };

  const handleImportFromDrive = async () => {
    if (!googleAccessToken) return;
    if (!(isAdmin ?? Boolean(auth.adminToken))) {
      onRequireAdmin();
      return;
    }
    setSyncing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await importFromGoogleDrive({
        allAlbums,
        existingPhotos: photos,
        accessToken: googleAccessToken,
        auth,
        onProgress: (label, done, total) => setProgress({ label, done, total }),
      });
      await onSyncComplete();
      if (res.albumsImported === 0 && res.photosImported === 0) {
        setStatusMessage('Tidak ada folder/foto baru di folder GALERI KAMERA Google Drive yang belum ada di galeri.');
      } else {
        setStatusMessage(
          `Impor selesai: ${res.albumsImported} album dan ${res.photosImported} foto/video berhasil dipulihkan dari Google Drive.`
        );
      }
    } catch (err) {
      handleErrorMsg(err, 'Gagal mengimpor dari Google Drive.');
    } finally {
      setSyncing(false);
      setProgress(null);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setStatusMessage(null);
    setDiagnostic(null);
    await googleSignOut();
    clearDriveFolderCache();
    onGoogleSignedOut();
  };

  const handleRefreshDriveToken = async () => {
    setTestingConn(true);
    setError(null);
    setStatusMessage(null);
    try {
      const { user, accessToken } = await refreshGoogleDriveSession(googleUser?.email || undefined);
      onGoogleSignedIn(user, accessToken);
      const res = await testGoogleDriveConnection(accessToken);
      setDiagnostic(res);
      setStatusMessage('Izin Google Drive berhasil diperbarui dan terverifikasi aktif!');
    } catch (err) {
      handleErrorMsg(err, 'Gagal memperbarui izin Google Drive.');
    } finally {
      setTestingConn(false);
    }
  };

  const [oauthBusy, setOauthBusy] = useState(false);

  const handleStartPermanentOAuth = async () => {
    setOauthBusy(true);
    setError(null);
    try {
      const { authUrl } = await startServerDriveOAuth(auth);
      window.location.href = authUrl;
    } catch (err) {
      handleErrorMsg(err, 'Gagal memulai koneksi OAuth Google Drive permanen.');
      setOauthBusy(false);
    }
  };

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const workspaceFolderUrl = workspaceDriveStatus?.rootFolderId
    ? `https://drive.google.com/drive/folders/${workspaceDriveStatus.rootFolderId}`
    : 'https://drive.google.com/drive/u/0/home';
  const driveLink = diagnostic?.rootFolderId
    ? `https://drive.google.com/drive/folders/${diagnostic.rootFolderId}`
    : workspaceFolderUrl;
  const needsDriveRefresh = Boolean(googleUser && (!googleAccessToken || isGoogleTokenNearExpiry()));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Google Drive Auto-Sync"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Cloud className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Google Drive Auto-Sync
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                Simpan album & foto otomatis ke folder GALERI KAMERA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {!error && workspaceDriveStatus?.persistentError && (
          <div className="mb-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
            {workspaceDriveStatus.persistentError}
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 flex items-start gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {workspaceDriveStatus?.connected && (
          <div className="mb-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/35 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200 truncate">
                  Database Google Drive Aplikasi Terhubung
                </span>
              </div>
              <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shrink-0">
                {workspaceDriveStatus.persistentAuth ? 'Persisten' : 'Sinkron 2 Arah'}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-indigo-800 dark:text-indigo-300">
              Semua pengguna workspace otomatis terhubung ke satu database terpadu di folder{' '}
              <span className="font-semibold">GALERI KAMERA</span> (termasuk manifest{' '}
              <code className="font-mono text-[10px]">galerikamera-db.json</code>) milik Admin (
              {workspaceDriveStatus.adminEmail || 'Workspace'}). Semua foto &amp; album yang diunggah pengguna mana pun tersinkron otomatis.
            </p>
            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              <div className="rounded-lg bg-white/80 dark:bg-neutral-900/70 px-2 py-1.5 border border-indigo-100 dark:border-indigo-900/50">
                <span className="block text-[10px] text-stone-500 dark:text-neutral-400">Database Drive</span>
                <span className="font-semibold text-stone-800 dark:text-stone-100">
                  {workspaceDriveStatus.totalSyncedAlbums ?? syncedAlbumCount} alb ·{' '}
                  {workspaceDriveStatus.totalSyncedPhotos ?? syncedPhotoCount} med
                </span>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-neutral-900/70 px-2 py-1.5 border border-indigo-100 dark:border-indigo-900/50">
                <span className="flex items-center gap-1 text-[10px] text-stone-500 dark:text-neutral-400">
                  <Users className="w-3 h-3" /> Pengguna
                </span>
                <span className="font-semibold text-stone-800 dark:text-stone-100">
                  {workspaceDriveStatus.totalWorkspaceUsers ?? 1} akun
                </span>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-neutral-900/70 px-2 py-1.5 border border-indigo-100 dark:border-indigo-900/50">
                <span className="flex items-center gap-1 text-[10px] text-stone-500 dark:text-neutral-400">
                  <Database className="w-3 h-3" /> Manifest
                </span>
                <span className="font-semibold text-stone-800 dark:text-stone-100 truncate block">
                  {formatSyncTime(workspaceDriveStatus.manifestSyncedAt) ||
                    formatSyncTime(workspaceDriveStatus.lastTwoWaySyncAt) ||
                    'Siap'}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] text-indigo-700/90 dark:text-indigo-300/90">
              <span>
                Antrean push: {workspaceDriveStatus.pendingAlbums} album · {workspaceDriveStatus.pendingPhotos} media
              </span>
              {Boolean(isAdmin ?? auth.adminToken) && (
                <a
                  href={workspaceFolderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300 hover:underline shrink-0"
                >
                  <span>Buka Drive</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            {workspaceDriveStatus.lastSyncSummary && (
              <p className="text-[10px] text-indigo-700/90 dark:text-indigo-300/90">
                Status terakhir: {workspaceDriveStatus.lastSyncSummary}
              </p>
            )}

            <div className="flex flex-col gap-1.5 pt-0.5">
              {canUseSharedSync && onSyncTwoWay && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    setSyncing(true);
                    setError(null);
                    setStatusMessage(null);
                    try {
                      const res = await onSyncTwoWay();
                      if (res?.throttled) {
                        setStatusMessage('Sinkronisasi baru saja dijalankan. Data Anda sudah mutakhir.');
                      } else if (res) {
                        setStatusMessage(
                          `Sinkronisasi 2 arah selesai: ${res.foldersPulled + res.photosPulled} ditarik dari Drive, ${res.foldersPushed + res.photosPushed} dikirim ke Drive, ${res.updatedItems} diperbarui.`
                        );
                      }
                    } catch (err) {
                      handleErrorMsg(err, 'Gagal menjalankan sinkronisasi 2 arah.');
                    } finally {
                      setSyncing(false);
                    }
                  }}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>Sinkronkan 2 Arah Sekarang</span>
                </button>
              )}

              {Boolean(isAdmin ?? auth.adminToken) &&
                onSyncPendingWorkspace &&
                workspaceDriveStatus.pendingAlbums + workspaceDriveStatus.pendingPhotos > 0 && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={async () => {
                      setSyncing(true);
                      setError(null);
                      try {
                        const res = await onSyncPendingWorkspace();
                        if (res) {
                          setStatusMessage(
                            `Sinkronisasi server selesai: ${res.foldersSynced} folder album dan ${res.photosSynced} media disinkronkan.`
                          );
                        }
                      } catch (err) {
                        handleErrorMsg(err, 'Gagal menyinkronkan antrean Drive.');
                      } finally {
                        setSyncing(false);
                      }
                    }}
                    className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white/90 dark:bg-neutral-900 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 disabled:opacity-60"
                  >
                    <FolderSync className="w-3.5 h-3.5" />
                    <span>Kirim Antrean Server ke Drive</span>
                  </button>
                )}

              {Boolean(isAdmin ?? auth.adminToken) && onDisconnectWorkspaceBridge && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    setSyncing(true);
                    setError(null);
                    setStatusMessage(null);
                    try {
                      await onDisconnectWorkspaceBridge();
                      setStatusMessage('Bridge Google Drive server diputuskan oleh Admin.');
                    } catch (err) {
                      handleErrorMsg(err, 'Gagal memutuskan bridge server.');
                    } finally {
                      setSyncing(false);
                    }
                  }}
                  className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white/80 dark:bg-neutral-900/70 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-60"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Putuskan Bridge Server</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!isConnected ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-stone-200">
                {workspaceDriveStatus?.connected ? (
                  <Cloud className="w-4 h-4 text-emerald-500" />
                ) : (
                  <CloudOff className="w-4 h-4 text-stone-400" />
                )}
                <span>
                  {workspaceDriveStatus?.connected
                    ? 'Akun Anda Sudah Tersambung ke Drive Aplikasi'
                    : 'Belum terhubung ke Google Drive'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-stone-600 dark:text-neutral-400">
                {workspaceDriveStatus?.connected
                  ? 'Anda tidak perlu menghubungkan akun Google pribadi. Semua foto & album yang dibuat di workspace otomatis tersimpan dan disinkronkan dua arah dengan Google Drive aplikasi.'
                  : 'Setiap kali Admin menghubungkan Google Drive, folder dan berkas album di GALERI KAMERA akan otomatis tersinkronisasi dua arah dengan folder '}
                {!workspaceDriveStatus?.connected && (
                  <span className="font-semibold text-stone-800 dark:text-stone-200">GALERI KAMERA</span>
                )}
                {!workspaceDriveStatus?.connected && ' di Google Drive.'}
              </p>
              <div className="flex items-start gap-1.5 pt-1 text-[11px] text-stone-500 dark:text-neutral-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  Terhubung ke Firebase <code className="font-mono">{firebaseConfig.projectId}</code> dengan izin terbatas{' '}
                  <code className="font-mono">drive.file</code>.
                </span>
              </div>
              {currentHost && (
                <p className="text-[10px] text-stone-400 break-all">
                  Domain aplikasi saat ini: <code className="font-mono">{currentHost}</code>
                </p>
              )}
            </div>

            <div className="space-y-2">
              {(isAdmin ?? Boolean(auth.adminToken)) ? (
                <>
                  {workspaceDriveStatus?.oauthReady && !workspaceDriveStatus?.persistentAuth && (
                    <button
                      type="button"
                      disabled={oauthBusy}
                      onClick={handleStartPermanentOAuth}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60"
                    >
                      {oauthBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                      <span>Hubungkan Drive Pusat Permanen (24/7)</span>
                    </button>
                  )}
                  {needsDriveRefresh && (
                    <button
                      type="button"
                      disabled={testingConn}
                      onClick={handleRefreshDriveToken}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60"
                    >
                      {testingConn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                      <span>Perbarui Izin Drive (1 Klik)</span>
                    </button>
                  )}
                  <div className="flex justify-center">
                    <GoogleSignInButton
                      onSuccess={async (user, token) => {
                        if (!token) {
                          setError(
                            'Izin akses Google Drive belum dicentang saat masuk. Silakan ulangi dan centang izin Google Drive pada dialog persetujuan Google.'
                          );
                          return;
                        }
                        setError(null);
                        onGoogleSignedIn(user, token);
                        setTestingConn(true);
                        try {
                          const res = await testGoogleDriveConnection(token);
                          setDiagnostic(res);
                          setStatusMessage('Terhubung & Google Drive API terverifikasi aktif!');
                        } catch (err) {
                          handleErrorMsg(err, 'Login berhasil, tetapi Google Drive API gagal diverifikasi.');
                        } finally {
                          setTestingConn(false);
                        }
                      }}
                      className="w-full min-h-[44px] justify-center"
                    />
                  </div>
                </>
              ) : (
                !workspaceDriveStatus?.connected &&
                (canOpenAdminLogin ? (
                  <button
                    type="button"
                    onClick={onRequireAdmin}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 px-4 py-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Masuk Mode Admin untuk Menghubungkan Drive</span>
                  </button>
                ) : (
                  <p className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 px-3.5 py-2.5 text-center text-xs text-stone-500 dark:text-neutral-400">
                    Google Drive pusat dikelola oleh Admin workspace.
                  </p>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Connected Account Card */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Terhubung ke Google Drive
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-stone-800 dark:text-stone-200">
                  {googleUser?.displayName || 'Akun Google'}
                </p>
                {googleUser?.email && (
                  <p className="truncate text-[11px] text-stone-500 dark:text-neutral-400">
                    {googleUser.email}
                  </p>
                )}
              </div>

              <a
                href={driveLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 py-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:border-indigo-400 shrink-0"
              >
                <span>Buka Drive</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Live Drive Quota & Folder Info when tested */}
            {diagnostic && (
              <div className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 px-3.5 py-2.5 text-[11px] text-stone-600 dark:text-neutral-300 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Status API: Terverifikasi (drive.file)
                  </span>
                  {diagnostic.limitBytes ? (
                    <span>
                      {formatFileSize(diagnostic.usedBytes)} / {formatFileSize(diagnostic.limitBytes)}
                    </span>
                  ) : (
                    <span>Terpakai: {formatFileSize(diagnostic.usedBytes)}</span>
                  )}
                </div>
                <div className="text-[10px] text-stone-400 truncate">
                  Folder root ID: <code className="font-mono">{diagnostic.rootFolderId}</code>
                </div>
              </div>
            )}

            {/* Auto-Sync Toggle */}
            <label className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 dark:border-neutral-800 p-3 cursor-pointer">
              <div>
                <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">
                  Auto-simpan album & foto baru
                </span>
                <span className="block text-[11px] text-stone-500 dark:text-neutral-400">
                  Buat folder & unggah otomatis ke Drive saat menyimpan di galeri
                </span>
              </div>
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>

            {/* Sync Statistics */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-3">
                <span className="block text-[11px] text-stone-500 dark:text-neutral-400">Album Tersinkron</span>
                <span className="mt-0.5 block text-base font-bold text-stone-900 dark:text-stone-100">
                  {syncedAlbumCount} / {allAlbums.length}
                </span>
              </div>
              <div className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-3">
                <span className="block text-[11px] text-stone-500 dark:text-neutral-400">Media Saat Ini</span>
                <span className="mt-0.5 block text-base font-bold text-stone-900 dark:text-stone-100">
                  {syncedPhotoCount} / {photos.length}
                </span>
              </div>
            </div>

            {/* Progress bar while syncing */}
            {syncing && progress && (
              <div className="space-y-1.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  <span className="truncate">{progress.label}</span>
                  <span className="shrink-0 ml-2">
                    {progress.done}/{progress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-indigo-200 dark:bg-indigo-900/60">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-200"
                    style={{
                      width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 100}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={syncing || testingConn}
                onClick={handleTestConnection}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 hover:border-emerald-400 py-2 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors disabled:opacity-60"
              >
                {testingConn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                ) : (
                  <Activity className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>{testingConn ? 'Memeriksa Koneksi Drive...' : 'Tes & Cek Status Koneksi Drive'}</span>
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncAll}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 py-2.5 text-xs sm:text-sm font-semibold text-white transition-colors disabled:opacity-60"
              >
                {syncing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FolderSync className="w-4 h-4" />
                )}
                <span>
                  {syncing
                    ? 'Memproses Sinkronisasi...'
                    : pendingAlbumCount + pendingPhotoCount > 0
                      ? `Kirim ${pendingAlbumCount + pendingPhotoCount} Item ke Drive`
                      : 'Periksa & Kirim ke Drive'}
                </span>
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={handleImportFromDrive}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 py-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 transition-colors disabled:opacity-60"
              >
                <CloudDownload className="w-4 h-4" />
                <span>Impor / Pulihkan dari Google Drive</span>
              </button>

              {!(isAdmin ?? Boolean(auth.adminToken)) && (
                <p className="text-center text-[11px] text-amber-600 dark:text-amber-400">
                  Pengaturan sinkronisasi pusat Google Drive hanya dapat diubah oleh Admin workspace.
                </p>
              )}

              <button
                type="button"
                disabled={syncing}
                onClick={handleDisconnect}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Putuskan Akun Google
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
