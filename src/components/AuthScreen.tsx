import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Moon,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  loginUser,
  loginUserWithGoogle,
  registerUser,
  requestPasswordReset,
  resetPasswordWithCode,
} from '../lib/api';
import type { AuthUser, DriveWorkspaceStatus, ShareInviteInfo } from '../types/gallery';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface AuthSlideshowPhoto {
  id: string;
  url: string;
  title: string;
  albumName?: string | null;
}

const FALLBACK_SLIDES: AuthSlideshowPhoto[] = [
  {
    id: 'fallback-golden-bloom',
    url: '/samples/golden-bloom.jpg',
    title: 'Peony di Jendela Pagi',
    albumName: 'Koleksi Kurasi',
  },
  {
    id: 'fallback-coastal-sunset',
    url: '/samples/coastal-sunset.jpg',
    title: 'Langit Aprikot di Tebing',
    albumName: 'Perjalanan',
  },
  {
    id: 'fallback-garden-picnic',
    url: '/samples/garden-picnic.jpg',
    title: 'Piknik Padang Bunga',
    albumName: 'Momen Hangat',
  },
  {
    id: 'fallback-mountain-mist',
    url: '/samples/mountain-mist.jpg',
    title: 'Kabut Lembah Pagi',
    albumName: 'Alam & Lanskap',
  },
  {
    id: 'fallback-twilight-lanterns',
    url: '/samples/twilight-lanterns.jpg',
    title: 'Lentera Senja',
    albumName: 'Cerita Malam',
  },
  {
    id: 'fallback-coffee-morning',
    url: '/samples/coffee-morning.jpg',
    title: 'Kopi Pagi di Teras',
    albumName: 'Keseharian',
  },
];

interface AuthScreenProps {
  initialMode?: 'login' | 'register';
  isDark: boolean;
  canReturnToGallery?: boolean;
  shareInvite?: ShareInviteInfo | null;
  slideshowPhotos?: AuthSlideshowPhoto[];
  onToggleTheme: () => void;
  onAuthSuccess: (payload: {
    userToken: string;
    user: AuthUser;
    adminToken?: string;
    driveStatus?: DriveWorkspaceStatus;
    googleUser?: User;
    googleAccessToken?: string;
  }) => void;
  onContinueAsGuest: () => void;
  onBackToLanding?: () => void;
}

type AuthScreenMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({
  initialMode = 'login',
  isDark,
  canReturnToGallery = false,
  shareInvite = null,
  slideshowPhotos = [],
  onToggleTheme,
  onAuthSuccess,
  onContinueAsGuest,
  onBackToLanding,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthScreenMode>(shareInvite ? 'register' : initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetDeliveryMode, setResetDeliveryMode] = useState<'admin-code' | 'email-link' | null>(null);

  const [slideIndex, setSlideIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(() => new Set());
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setMode(shareInvite ? 'register' : initialMode);
  }, [initialMode, shareInvite]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const slides = useMemo(() => {
    const merged: AuthSlideshowPhoto[] = [];
    const seen = new Set<string>();

    for (const item of slideshowPhotos) {
      if (!item.url || brokenUrls.has(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      merged.push(item);
      if (merged.length >= 12) break;
    }

    if (merged.length < 2) {
      for (const fallback of FALLBACK_SLIDES) {
        if (brokenUrls.has(fallback.url) || seen.has(fallback.url)) continue;
        seen.add(fallback.url);
        merged.push(fallback);
        if (merged.length >= 6) break;
      }
    }

    return merged;
  }, [slideshowPhotos, brokenUrls]);

  useEffect(() => {
    if (slideIndex >= slides.length && slides.length > 0) {
      setSlideIndex(0);
    }
  }, [slideIndex, slides.length]);

  useEffect(() => {
    if (slides.length <= 1 || reducedMotion) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [slides.length, reducedMotion]);

  const activeSlide = slides[slideIndex] || slides[0] || null;

  const switchMode = (next: AuthScreenMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setResetDeliveryMode(null);
  };

  const handlePrevSlide = () => {
    if (slides.length <= 1) return;
    setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const handleNextSlide = () => {
    if (slides.length <= 1) return;
    setSlideIndex((prev) => (prev + 1) % slides.length);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Nama lengkap minimal 2 karakter.');
        return;
      }
      if (password.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    }

    if (mode === 'reset') {
      if (resetCode.trim().length < 6) {
        setError('Masukkan kode pemulihan yang valid.');
        return;
      }
      if (password.length < 6) {
        setError('Kata sandi baru minimal 6 karakter.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await registerUser({
          name: name.trim(),
          email: email.trim(),
          password,
          shareToken: shareInvite?.token,
        });
        onAuthSuccess({
          userToken: res.token,
          user: res.user,
          adminToken: res.adminToken,
          driveStatus: res.driveStatus,
        });
      } else if (mode === 'login') {
        const res = await loginUser({
          email: email.trim(),
          password,
          shareToken: shareInvite?.token,
        });
        onAuthSuccess({
          userToken: res.token,
          user: res.user,
          adminToken: res.adminToken,
          driveStatus: res.driveStatus,
        });
      } else if (mode === 'forgot') {
        const res = await requestPasswordReset(email.trim());
        setNotice(res.message);
        const delivery = res.deliveryMode ?? 'admin-code';
        setResetDeliveryMode(delivery);
        if (delivery !== 'email-link') {
          setMode('reset');
        }
      } else {
        await resetPasswordWithCode({
          email: email.trim(),
          code: resetCode.trim(),
          newPassword: password,
        });
        setPassword('');
        setResetCode('');
        setMode('login');
        setNotice('Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru Anda.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autentikasi gagal. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (gUser: User, accessToken: string) => {
    setGoogleBusy(true);
    setError(null);
    try {
      const idToken = await gUser.getIdToken();
      const res = await loginUserWithGoogle({
        idToken,
        displayName: gUser.displayName || undefined,
        photoURL: gUser.photoURL,
        shareToken: shareInvite?.token,
      });
      onAuthSuccess({
        userToken: res.token,
        user: res.user,
        adminToken: res.adminToken,
        driveStatus: res.driveStatus,
        googleUser: gUser,
        googleAccessToken: accessToken || undefined,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menyelesaikan login Google dengan server GALERI KAMERA.'
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col justify-between overflow-x-clip bg-neutral-950 text-stone-100 pt-safe pb-safe">
      {/* Full-Page Album Slideshow Background */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-br from-neutral-950 via-stone-900 to-neutral-950">
        {slides.map((slide, idx) => {
          const isActive = idx === slideIndex;
          const isNext = slides.length > 1 && idx === (slideIndex + 1) % slides.length;
          // Only mount current & next slide so AuthScreen doesn't eagerly download 5+ MB of background images upfront
          if (!isActive && !isNext) return null;
          return (
            <img
              key={slide.id}
              src={slide.url}
              alt={slide.title}
              loading={isActive ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => {
                setBrokenUrls((prev) => {
                  const next = new Set(prev);
                  next.add(slide.url);
                  return next;
                });
              }}
              className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-[1400ms] ease-out motion-reduce:transition-none ${
                isActive ? 'opacity-100 scale-100' : 'opacity-0 scale-105 motion-reduce:scale-100'
              }`}
            />
          );
        })}

        {/* Measured contrast scrim so text & centered card remain legible over bright or dark photos */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/35 to-black/75" />
      </div>

      {/* Top Utility Bar */}
      <header className="relative z-10 w-full px-3.5 sm:px-8 pt-2.5 sm:pt-4 pb-1 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToLanding}
          className="flex items-center gap-2.5 shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-pink-500 text-white shadow-md">
            <Camera className="w-4 h-4" />
          </span>
          <span className="font-editorial text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            GALERI KAMERA
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {onBackToLanding && !shareInvite && (
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-black/40 px-3.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Beranda</span>
            </button>
          )}
          {canReturnToGallery && !shareInvite && (
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-black/40 px-3.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Galeri</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/25 bg-black/40 text-white backdrop-blur-md hover:bg-white/15 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-indigo-200" />}
          </button>
        </div>
      </header>

      {/* Centered Login / Auth Form Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-3.5 py-2.5 sm:px-6 sm:py-4">
        <div className="w-full max-w-[400px] sm:max-w-[420px] rounded-2xl border border-white/40 dark:border-white/15 bg-white/68 dark:bg-neutral-900/66 text-stone-900 dark:text-stone-100 p-4 sm:p-7 shadow-2xl backdrop-blur-xl space-y-3 sm:space-y-4">
          <div className="space-y-1 text-center">
            {mode !== 'login' && (
              <div className="flex justify-start pb-0.5">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-white/50 dark:hover:bg-white/10 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali ke Masuk</span>
                </button>
              </div>
            )}

            <h1 className="font-editorial text-xl sm:text-[26px] font-bold tracking-tight text-stone-900 dark:text-white [text-wrap:balance]">
              {mode === 'login'
                ? 'Masuk ke GALERI KAMERA'
                : mode === 'register'
                ? 'Daftar Akun GALERI KAMERA'
                : mode === 'forgot'
                ? 'Lupa Kata Sandi'
                : 'Atur Ulang Kata Sandi'}
            </h1>
            <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300 leading-snug">
              {mode === 'login'
                ? 'Masukkan email dan kata sandi Anda untuk membuka koleksi album dan kenangan.'
                : mode === 'register'
                ? 'Buat akun baru untuk masuk ke Workspace GALERI KAMERA dan berkolaborasi bersama.'
                : mode === 'forgot'
                ? 'Masukkan email akun Anda untuk memulihkan akses kata sandi.'
                : 'Masukkan kode pemulihan 8 karakter dari Admin dan kata sandi baru Anda.'}
            </p>
          </div>

          {shareInvite && (
            <div className="rounded-xl border border-indigo-300/80 dark:border-indigo-700/70 bg-indigo-50/90 dark:bg-indigo-950/65 px-3.5 py-2.5 text-left space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-100 truncate">
                  Undangan: {shareInvite.title}
                </span>
                <span className="shrink-0 rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  {shareInvite.assignedRole === 'admin'
                    ? 'Admin'
                    : shareInvite.assignedRole === 'viewer'
                      ? 'Penonton'
                      : 'Kontributor'}
                </span>
              </div>
              <p className="text-[11px] leading-snug text-indigo-800 dark:text-indigo-200">
                Wajib daftar atau masuk akun terlebih dahulu untuk membuka{' '}
                {shareInvite.albumName ? `album "${shareInvite.albumName}"` : 'workspace galeri ini'}.
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-300/80 dark:border-rose-900/70 bg-rose-50/90 dark:bg-rose-950/75 px-3.5 py-2.5 text-xs leading-relaxed text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-300/80 dark:border-emerald-900/70 bg-emerald-50/90 dark:bg-emerald-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-stone-800 dark:text-stone-200 mb-1"
                >
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-stone-500 dark:text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Masukkan nama lengkap"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    className="h-11 w-full rounded-xl border border-stone-300/80 dark:border-white/15 bg-white/85 dark:bg-neutral-950/75 pl-10 pr-3.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-stone-800 dark:text-stone-200 mb-1"
              >
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-stone-500 dark:text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  required
                  maxLength={160}
                  autoComplete="email"
                  className="h-11 w-full rounded-xl border border-stone-300/80 dark:border-white/15 bg-white/85 dark:bg-neutral-950/75 pl-10 pr-3.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-colors"
                />
              </div>
            </div>

            {mode === 'reset' && (
              <div>
                <label
                  htmlFor="auth-reset-code"
                  className="block text-xs font-semibold text-stone-800 dark:text-stone-200 mb-1"
                >
                  Kode Pemulihan (8 Karakter)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-stone-500 dark:text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-reset-code"
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                    placeholder="A1B2C3D4"
                    required
                    minLength={6}
                    maxLength={32}
                    className="h-11 w-full rounded-xl border border-stone-300/80 dark:border-white/15 bg-white/85 dark:bg-neutral-950/75 pl-10 pr-3.5 font-mono text-sm uppercase tracking-wider text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-stone-800 dark:text-stone-200"
                  >
                    {mode === 'reset' ? 'Kata Sandi Baru' : 'Kata Sandi'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-500 dark:text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'register' || mode === 'reset'
                        ? 'Minimal 6 karakter'
                        : 'Masukkan kata sandi'
                    }
                    required
                    minLength={mode === 'register' || mode === 'reset' ? 6 : 1}
                    maxLength={72}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="h-11 w-full rounded-xl border border-stone-300/80 dark:border-white/15 bg-white/85 dark:bg-neutral-950/75 pl-10 pr-10 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-semibold text-stone-800 dark:text-stone-200 mb-1"
                >
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-500 dark:text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    required
                    minLength={6}
                    maxLength={72}
                    autoComplete="new-password"
                    className="h-11 w-full rounded-xl border border-stone-300/80 dark:border-white/15 bg-white/85 dark:bg-neutral-950/75 pl-10 pr-3.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || googleBusy}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] px-4 text-sm font-semibold text-white shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {mode === 'login'
                  ? 'Masuk'
                  : mode === 'register'
                  ? 'Daftar & Masuk'
                  : mode === 'forgot'
                  ? 'Kirim Permintaan Pemulihan'
                  : 'Simpan Kata Sandi Baru'}
              </span>
            </button>

            {mode === 'forgot' && resetDeliveryMode !== 'email-link' && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="w-full py-1 text-center text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
              >
                Sudah menerima kode pemulihan? Masukkan di sini
              </button>
            )}
          </form>

          {(mode === 'login' || mode === 'register') && (
            <>
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-stone-300/70 dark:border-white/15" />
                <span className="mx-3 text-xs text-stone-600 dark:text-stone-300">atau</span>
                <div className="flex-grow border-t border-stone-300/70 dark:border-white/15" />
              </div>

              <GoogleSignInButton
                label={mode === 'login' ? 'Masuk dengan Google' : 'Daftar dengan Google'}
                includeDriveScope={false}
                onSuccess={handleGoogleSuccess}
                className="w-full justify-center"
              />

              {googleBusy && (
                <div className="flex items-center justify-center gap-2 text-xs text-indigo-700 dark:text-indigo-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyiapkan sesi akun Google Anda...</span>
                </div>
              )}
            </>
          )}

          {/* Switch Prompt between Login & Register */}
          <div className="border-t border-stone-300/60 dark:border-white/15 pt-3 text-center text-xs sm:text-sm text-stone-700 dark:text-stone-200">
            {mode === 'login' ? (
              <>
                Belum memiliki akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                >
                  Daftar sekarang
                </button>
              </>
            ) : (
              <>
                Sudah memiliki akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                >
                  Masuk di sini
                </button>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Bottom Bar: Active Album Slide Info & Legal Links */}
      <footer className="relative z-10 w-full px-3.5 sm:px-8 pb-3 sm:pb-5 pt-1 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-stone-200">
        {activeSlide ? (
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {slides.length > 1 && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handlePrevSlide}
                  aria-label="Foto latar sebelumnya"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/25 bg-black/40 text-white backdrop-blur-md hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextSlide}
                  aria-label="Foto latar berikutnya"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/25 bg-black/40 text-white backdrop-blur-md hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
            <div className="min-w-0 truncate text-stone-200/90">
              <span className="font-semibold text-white">{activeSlide.title}</span>
              {activeSlide.albumName && (
                <>
                  <span aria-hidden="true" className="mx-1 text-stone-400 hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden sm:inline text-stone-300">{activeSlide.albumName}</span>
                </>
              )}
              {slides.length > 1 && (
                <>
                  <span aria-hidden="true" className="mx-1 text-stone-400">
                    ·
                  </span>
                  <span className="tabular-nums text-stone-300">
                    {slideIndex + 1}/{slides.length}
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <span className="text-stone-300 truncate">GALERI KAMERA · Galeri Pribadi Modern</span>
        )}

        <div className="flex items-center gap-2 text-stone-300 shrink-0">
          <span className="hidden sm:inline">© 2026 GALERI KAMERA by Moh Abdul Azis by Moh Abdul Azis</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <a
            href="/privacy.html"
            className="font-medium text-white/90 hover:text-white underline underline-offset-2 whitespace-nowrap"
          >
            Privasi
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/terms.html"
            className="font-medium text-white/90 hover:text-white underline underline-offset-2 whitespace-nowrap"
          >
            Ketentuan
          </a>
        </div>
      </footer>
    </div>
  );
}
