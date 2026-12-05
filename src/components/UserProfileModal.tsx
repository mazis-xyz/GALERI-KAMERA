import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, LogOut, User as UserIcon, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type AuthContextHeaders, changeUserPassword, updateUserProfile } from '../lib/api';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AuthUser } from '../types/gallery';

interface UserProfileModalProps {
  isOpen: boolean;
  user: AuthUser | null;
  auth: AuthContextHeaders;
  onUserUpdated: (user: AuthUser, token?: string) => void;
  onLogout: () => void;
  onClose: () => void;
}

export function UserProfileModal({
  isOpen,
  user,
  auth,
  onUserUpdated,
  onLogout,
  onClose,
}: UserProfileModalProps) {
  useBodyScrollLock(Boolean(isOpen && user));
  const [name, setName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && user) {
      setName(user.name);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(null);
      setError(null);
    }
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const hasExistingPassword = user.hasPassword ?? user.provider === 'password';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Nama tampilan minimal 2 karakter.');
      return;
    }
    setProfileBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateUserProfile(trimmed, auth);
      onUserUpdated(res.user);
      setNotice('Nama profil berhasil diperbarui.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui nama profil.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 6) {
      setError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await changeUserPassword(currentPassword, newPassword, auth);
      onUserUpdated(res.user, res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(
        hasExistingPassword
          ? 'Kata sandi akun berhasil diperbarui.'
          : 'Kata sandi tambahan berhasil diatur untuk masuk lewat email.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah kata sandi.');
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Profil Akun Pengguna"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-full object-cover shrink-0 border border-stone-200 dark:border-neutral-700"
              />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white shrink-0">
                {user.name.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-stone-900 dark:text-stone-100">
                {user.name}
              </h2>
              <p className="truncate text-xs text-stone-500 dark:text-neutral-400">
                {user.email}
              </p>
              <p className="text-[11px] text-stone-400 dark:text-neutral-500">
                {user.role === 'admin'
                  ? 'Admin'
                  : user.role === 'contributor'
                    ? 'Kontributor'
                    : user.role === 'viewer'
                      ? 'Penonton'
                      : 'Member'}
                <span aria-hidden="true"> · </span>
                {user.provider === 'google' ? 'Akun Google' : 'Email & Sandi'}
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

        {/* Edit Display Name */}
        <form onSubmit={handleSaveName} className="space-y-3 border-t border-stone-200 dark:border-neutral-800 pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
            <UserIcon className="w-4 h-4 text-indigo-500" />
            <span>Nama Tampilan</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={80}
              className="flex-1 h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={profileBusy}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 text-xs font-semibold text-white disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {profileBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Simpan</span>
            </button>
          </div>
        </form>

        {/* Change / Set Password */}
        <form onSubmit={handleSavePassword} className="space-y-3 border-t border-stone-200 dark:border-neutral-800 pt-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
              <KeyRound className="w-4 h-4 text-indigo-500" />
              {hasExistingPassword ? 'Ubah Kata Sandi' : 'Atur Kata Sandi Email (Opsional)'}
            </span>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? 'Sembunyikan' : 'Tampilkan'}</span>
            </button>
          </div>

          {hasExistingPassword && (
            <input
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Kata sandi saat ini"
              required
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          )}

          <input
            type={showPasswords ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Kata sandi baru (minimal 6 karakter)"
            required
            minLength={6}
            maxLength={72}
            className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
          />

          <input
            type={showPasswords ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Konfirmasi kata sandi baru"
            required
            minLength={6}
            maxLength={72}
            className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs sm:text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
          />

          <button
            type="submit"
            disabled={passwordBusy}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 hover:border-indigo-400 px-4 text-xs font-semibold text-stone-800 dark:text-stone-100 disabled:opacity-60"
          >
            {passwordBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{hasExistingPassword ? 'Perbarui Kata Sandi' : 'Simpan Kata Sandi'}</span>
          </button>
        </form>

        <div className="border-t border-stone-200 dark:border-neutral-800 pt-4 flex items-center justify-start gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar Akun</span>
          </button>
        </div>
      </div>
    </div>
  );
}
