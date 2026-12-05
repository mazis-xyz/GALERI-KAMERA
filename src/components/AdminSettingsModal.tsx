import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Copy,
  Download,
  Eraser,
  History,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type AuthContextHeaders,
  changeAdminPin,
  clearSampleGallery,
  exportGalleryBackup,
  fetchAdminSettings,
  fetchWorkspaceUsers,
  issueMemberResetCode,
  updateAdminGoogleBinding,
  updateMemberUploadSetting,
  updatePrivacyGateSetting,
  updateWorkspaceUserRole,
} from '../lib/api';
import { useBodyScrollLock } from '../lib/scrollLock';
import type {
  PasswordResetRequestItem,
  UserRole,
  WorkspaceUserSummary,
} from '../types/gallery';

interface AdminSettingsModalProps {
  isOpen: boolean;
  auth: AuthContextHeaders;
  googleUser: User | null;
  onOpenTrash: () => void;
  onOpenActivityLog?: () => void;
  onGalleryChanged?: () => void;
  onMemberUploadChanged?: (allowed: boolean) => void;
  onPrivacyGateChanged?: (requireAuth: boolean) => void;
  onPinTokenRefreshed?: (token: string) => void;
  onClose: () => void;
}

export function AdminSettingsModal({
  isOpen,
  auth,
  googleUser,
  onOpenTrash,
  onOpenActivityLog,
  onGalleryChanged,
  onMemberUploadChanged,
  onPrivacyGateChanged,
  onPinTokenRefreshed,
  onClose,
}: AdminSettingsModalProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [boundEmail, setBoundEmail] = useState('');
  const [hasCustomPin, setHasCustomPin] = useState(false);
  const [managedByEnv, setManagedByEnv] = useState(false);
  const [allowMemberUploads, setAllowMemberUploads] = useState(false);
  const [requireAuthToView, setRequireAuthToView] = useState(false);
  const [sampleCount, setSampleCount] = useState(0);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequestItem[]>([]);
  const [workspaceUsers, setWorkspaceUsers] = useState<WorkspaceUserSummary[]>([]);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{ code: string; email: string } | null>(null);
  const [confirmClearSamples, setConfirmClearSamples] = useState(false);

  const [loadingSettings, setLoadingSettings] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [memberUploadBusy, setMemberUploadBusy] = useState(false);
  const [privacyGateBusy, setPrivacyGateBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    setError(null);
    setCurrentPin('');
    setNewPin('');
    setConfirmClearSamples(false);
    setIssuedCodeInfo(null);
    setLoadingSettings(true);
    Promise.all([
      fetchAdminSettings(auth),
      fetchWorkspaceUsers(auth).catch(() => []),
    ])
      .then(([res, users]) => {
        setHasCustomPin(res.hasCustomPin);
        setManagedByEnv(res.managedByEnv);
        setBoundEmail(res.adminGoogleEmail || '');
        setAllowMemberUploads(res.allowMemberUploads);
        setRequireAuthToView(Boolean(res.requireAuthToView));
        setSampleCount(res.sampleCount);
        setResetRequests(res.resetRequests);
        setWorkspaceUsers(users);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Gagal memuat pengaturan Admin.');
      })
      .finally(() => setLoadingSettings(false));
  }, [isOpen, auth]);

  if (!isOpen) return null;

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await changeAdminPin(currentPin, newPin, auth);
      if (res?.token) {
        onPinTokenRefreshed?.(res.token);
      }
      setHasCustomPin(true);
      setCurrentPin('');
      setNewPin('');
      setNotice('PIN Admin berhasil diperbarui!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleSaveGoogleBinding = async (emailVal: string | null) => {
    setEmailBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateAdminGoogleBinding(emailVal, auth);
      setBoundEmail(res.adminGoogleEmail || '');
      setNotice(
        res.adminGoogleEmail
          ? `Akun ${res.adminGoogleEmail} ditautkan untuk akses Admin 1-klik.`
          : 'Tautan akun Google Admin dihapus.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan email Admin.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleToggleMemberUploads = async (nextValue: boolean) => {
    setMemberUploadBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateMemberUploadSetting(nextValue, auth);
      setAllowMemberUploads(res.allowMemberUploads);
      onMemberUploadChanged?.(res.allowMemberUploads);
      setNotice(
        res.allowMemberUploads
          ? 'Member terdaftar kini diizinkan mengunggah foto & membuat album publik.'
          : 'Unggahan media kembali dibatasi hanya untuk Admin.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui hak akses member.');
    } finally {
      setMemberUploadBusy(false);
    }
  };

  const handleTogglePrivacyGate = async (nextValue: boolean) => {
    setPrivacyGateBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updatePrivacyGateSetting(nextValue, auth);
      setRequireAuthToView(res.requireAuthToView);
      onPrivacyGateChanged?.(res.requireAuthToView);
      setNotice(
        res.requireAuthToView
          ? 'Galeri dikunci — pengguna wajib masuk akun untuk melihat isi galeri.'
          : 'Galeri kembali terbuka untuk pratinjau tanpa masuk akun.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui privasi galeri.');
    } finally {
      setPrivacyGateBusy(false);
    }
  };

  const handleClearSamples = async () => {
    setSampleBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await clearSampleGallery(auth);
      setSampleCount(0);
      setConfirmClearSamples(false);
      onGalleryChanged?.();
      setNotice(
        `${res.deletedPhotos} foto sampel dan ${res.deletedAlbums} album contoh kosong berhasil dibersihkan.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membersihkan data sampel.');
    } finally {
      setSampleBusy(false);
    }
  };

  const handleIssueResetCode = async (reqItem: PasswordResetRequestItem) => {
    setResetBusyId(reqItem.userId);
    setError(null);
    setNotice(null);
    try {
      const res = await issueMemberResetCode(reqItem.userId, auth);
      setIssuedCodeInfo({ code: res.code, email: res.userEmail });
      setResetRequests((prev) =>
        prev.map((r) => (r.userId === reqItem.userId ? { ...r, hasIssuedCode: true } : r))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat kode pemulihan.');
    } finally {
      setResetBusyId(null);
    }
  };

  const handleChangeMemberRole = async (userId: string, nextRole: UserRole) => {
    setRoleBusyId(userId);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateWorkspaceUserRole(userId, nextRole, auth);
      setWorkspaceUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: updated.role } : u))
      );
      setNotice(`Peran ${updated.name} diubah menjadi ${updated.role}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah peran anggota.');
    } finally {
      setRoleBusyId(null);
    }
  };

  const handleDownloadBackup = async () => {
    setBackupBusy(true);
    setError(null);
    try {
      const data = await exportGalleryBackup(auth);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `galerikamera-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      setNotice('Backup JSON album & metadata foto berhasil diunduh.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keamanan dan Pengaturan Admin"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Keamanan & Pengaturan Admin
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                Kelola PIN, privasi galeri, izin member, pemulihan & backup
              </p>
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
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {/* Change Admin PIN */}
        <div className="space-y-3 rounded-xl border border-stone-200 dark:border-neutral-800 p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
              <KeyRound className="w-4 h-4 text-indigo-500" />
              PIN Admin
            </span>
            <span className="text-[11px] text-stone-500 dark:text-neutral-400">
              {loadingSettings
                ? 'Memuat...'
                : managedByEnv
                ? 'Dikelola via Environment Server'
                : hasCustomPin
                ? 'PIN kustom aktif'
                : 'Aktif'}
            </span>
          </div>

          {managedByEnv ? (
            <p className="text-[11px] leading-relaxed text-stone-500 dark:text-neutral-400">
              PIN Admin saat ini dikunci oleh konfigurasi variabel lingkungan server (<code className="font-mono">ADMIN_PIN</code>). Perbarui melalui pengaturan environment hosting bila ingin menggantinya.
            </p>
          ) : (
            <form onSubmit={handleChangePin} className="space-y-2.5">
              <input
                type="password"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                placeholder="PIN saat ini"
                required
                minLength={4}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs text-stone-900 dark:text-stone-100"
              />
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="PIN baru (minimal 4 karakter)"
                required
                minLength={4}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs text-stone-900 dark:text-stone-100"
              />
              <button
                type="submit"
                disabled={pinBusy}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {pinBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan PIN Baru
              </button>
            </form>
          )}
        </div>

        {/* Gallery Privacy Gate */}
        <div className="rounded-xl border border-stone-200 dark:border-neutral-800 p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
                <Lock className="w-4 h-4 text-amber-500" />
                Kunci Galeri Sebelum Masuk
              </span>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                Wajibkan pengunjung masuk akun terlebih dahulu untuk melihat daftar album maupun foto publik (tautan berbagi khusus tetap aktif).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={requireAuthToView}
              aria-label="Kunci Galeri Sebelum Masuk"
              disabled={privacyGateBusy || loadingSettings}
              onClick={() => handleTogglePrivacyGate(!requireAuthToView)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                requireAuthToView ? 'bg-indigo-600' : 'bg-stone-300 dark:bg-neutral-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  requireAuthToView ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Member Upload Permissions & Workspace Users */}
        <div className="rounded-xl border border-stone-200 dark:border-neutral-800 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
                <Users className="w-4 h-4 text-indigo-500" />
                Hak Akses Member Terdaftar
              </span>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                Izinkan semua member ikut mengunggah foto/video dan membuat album ke workspace.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={allowMemberUploads}
              aria-label="Izinkan Member Mengunggah"
              disabled={memberUploadBusy || loadingSettings}
              onClick={() => handleToggleMemberUploads(!allowMemberUploads)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                allowMemberUploads ? 'bg-indigo-600' : 'bg-stone-300 dark:bg-neutral-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  allowMemberUploads ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {workspaceUsers.length > 0 && (
            <div className="border-t border-stone-200/80 dark:border-neutral-800 pt-2.5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-neutral-400">
                Anggota Workspace ({workspaceUsers.length})
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {workspaceUsers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/70 dark:border-neutral-800 bg-stone-50/70 dark:bg-neutral-950/60 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-stone-800 dark:text-stone-100">
                        {member.name}
                      </p>
                      <p className="truncate text-[10px] text-stone-500 dark:text-neutral-400">
                        {member.email}
                      </p>
                    </div>
                    <select
                      aria-label={`Peran untuk ${member.name}`}
                      disabled={roleBusyId === member.id}
                      value={member.role}
                      onChange={(e) => handleChangeMemberRole(member.id, e.target.value as UserRole)}
                      className="h-8 rounded-lg border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 text-[11px] font-medium text-stone-800 dark:text-stone-100 shrink-0"
                    >
                      <option value="contributor">Kontributor</option>
                      <option value="viewer">Penonton</option>
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Google Admin Binding */}
        <div className="space-y-2.5 rounded-xl border border-stone-200 dark:border-neutral-800 p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
            <Mail className="w-4 h-4 text-sky-500" />
            <span>Akses Admin via Akun Google</span>
          </div>
          <p className="text-[11px] text-stone-500 dark:text-neutral-400">
            Tautkan email Google pemilik agar bisa masuk Mode Admin tanpa mengetik PIN setiap kali.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="email"
              value={boundEmail}
              onChange={(e) => setBoundEmail(e.target.value)}
              placeholder="email@gmail.com"
              className="flex-1 h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs text-stone-900 dark:text-stone-100"
            />
            <button
              type="button"
              disabled={emailBusy || !boundEmail.trim()}
              onClick={() => handleSaveGoogleBinding(boundEmail.trim())}
              className="h-11 rounded-xl bg-stone-900 dark:bg-stone-100 px-3.5 text-xs font-semibold text-white dark:text-stone-900 disabled:opacity-50"
            >
              Tautkan
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {googleUser?.email && googleUser.email.toLowerCase() !== boundEmail.toLowerCase() && (
              <button
                type="button"
                disabled={emailBusy}
                onClick={() => handleSaveGoogleBinding(googleUser.email!)}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Pakai akun aktif ({googleUser.email})
              </button>
            )}
            {boundEmail && (
              <button
                type="button"
                disabled={emailBusy}
                onClick={() => handleSaveGoogleBinding(null)}
                className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline ml-auto"
              >
                Hapus Tautan
              </button>
            )}
          </div>
        </div>

        {/* Password Reset Requests from Members */}
        {resetRequests.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-stone-200 dark:border-neutral-800 p-4">
            <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">
              Permintaan Pemulihan Sandi ({resetRequests.length})
            </span>
            {issuedCodeInfo && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-stone-700 dark:text-stone-200">
                    Kode 15 menit untuk {issuedCodeInfo.email}:
                  </p>
                  <p className="font-mono text-sm font-bold tracking-widest text-indigo-600 dark:text-indigo-300">
                    {issuedCodeInfo.code}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(issuedCodeInfo.code);
                      setNotice(`Kode pemulihan ${issuedCodeInfo.code} disalin ke papan klip.`);
                    } catch {
                      setError('Gagal menyalin kode otomatis. Silakan salin manual.');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  Salin
                </button>
              </div>
            )}
            <div className="space-y-2">
              {resetRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/80 dark:border-neutral-800 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-stone-800 dark:text-stone-100">
                      {reqItem.userName}
                    </p>
                    <p className="truncate text-[11px] text-stone-500 dark:text-neutral-400">
                      {reqItem.userEmail}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={resetBusyId === reqItem.userId}
                    onClick={() => handleIssueResetCode(reqItem)}
                    className="rounded-lg border border-stone-300 dark:border-neutral-700 px-2.5 py-1.5 text-[11px] font-semibold text-stone-800 dark:text-stone-100 hover:border-indigo-400 whitespace-nowrap shrink-0"
                  >
                    {resetBusyId === reqItem.userId ? 'Membuat...' : 'Buat Kode'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clear Initial Sample Data */}
        {sampleCount > 0 && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  Bersihkan Data Sampel ({sampleCount} foto contoh)
                </p>
                <p className="text-[11px] text-stone-600 dark:text-neutral-400">
                  Hapus foto & album contoh bawaan agar galeri bersih siap dipublikasikan.
                </p>
              </div>
            </div>
            {!confirmClearSamples ? (
              <button
                type="button"
                onClick={() => setConfirmClearSamples(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Hapus Semua Data Sampel</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sampleBusy}
                  onClick={handleClearSamples}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {sampleBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Ya, Hapus Data Sampel
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearSamples(false)}
                  className="rounded-xl border border-stone-300 dark:border-neutral-700 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        )}

        {/* Trash, Activity Log & Backup */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTrash();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-700 py-2.5 px-2 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
          >
            <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
            <span>Tempat Sampah</span>
          </button>
          {onOpenActivityLog && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenActivityLog();
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-700 py-2.5 px-2 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
            >
              <History className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Log Aktivitas</span>
            </button>
          )}
          <button
            type="button"
            disabled={backupBusy}
            onClick={handleDownloadBackup}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-700 py-2.5 px-2 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 col-span-2 sm:col-span-1"
          >
            {backupBusy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Download className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>Backup JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
}
