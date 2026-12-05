import {
  BookOpen,
  Camera,
  Cloud,
  FolderOpen,
  FolderPlus,
  Heart,
  History,
  Images,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Moon,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../types/gallery';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activeSection: 'gallery' | 'albums' | 'favorites';
  searchQuery: string;
  isAdmin: boolean;
  canContribute?: boolean;
  canEditPhotos?: boolean;
  canOpenAdminLogin?: boolean;
  isDark: boolean;
  isGoogleConnected: boolean;
  workspaceDriveConnected?: boolean;
  currentUser?: AuthUser | null;
  onSelectSection: (section: 'gallery' | 'albums' | 'favorites') => void;
  onSearchChange: (q: string) => void;
  onOpenFlipbook: () => void;
  onOpenCollage: () => void;
  onOpenShare: () => void;
  onOpenGoogleDrive: () => void;
  onOpenActivityLog?: () => void;
  onOpenUpload: () => void;
  onOpenCreateAlbum: () => void;
  onOpenAdminSettings?: () => void;
  onOpenTrash?: () => void;
  onToggleTheme: () => void;
  onOpenAdminLogin: () => void;
  onLogoutAdmin: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onOpenProfile?: () => void;
  onOpenLegal?: () => void;
  onLogoutUser?: () => void;
}

export function Header({
  activeSection,
  searchQuery,
  isAdmin,
  canContribute = false,
  canEditPhotos = false,
  canOpenAdminLogin = false,
  isDark,
  isGoogleConnected,
  workspaceDriveConnected = false,
  currentUser,
  onSelectSection,
  onSearchChange,
  onOpenFlipbook,
  onOpenCollage,
  onOpenShare,
  onOpenGoogleDrive,
  onOpenActivityLog,
  onOpenUpload,
  onOpenCreateAlbum,
  onOpenAdminSettings,
  onOpenTrash,
  onToggleTheme,
  onOpenAdminLogin,
  onLogoutAdmin,
  onOpenAuth,
  onOpenProfile,
  onOpenLegal,
  onLogoutUser,
}: HeaderProps) {
  const driveActive = Boolean(isGoogleConnected || workspaceDriveConnected);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const profileToggleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!profileToggleRef.current || !profileToggleRef.current.contains(target))
      ) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/85 dark:border-neutral-800/85 bg-white/90 dark:bg-neutral-950/90 backdrop-blur-xl pt-safe">
      <div className="mx-auto max-w-7xl px-3 sm:px-6">
        <div className="flex h-12 sm:h-14 items-center justify-between gap-2">
          {/* Left: Brand & Primary Nav */}
          <div className="flex items-center gap-3 sm:gap-5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectSection('gallery')}
              className="flex items-center gap-2 shrink-0 group"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-pink-500 text-white shadow-sm">
                <Camera className="w-4 h-4" />
              </span>
              <span className="font-editorial text-base sm:text-lg font-bold tracking-tight text-stone-900 dark:text-stone-100">
                GALERIKU
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectSection('gallery')}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'gallery'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800/70'
                }`}
              >
                <Images className="w-3.5 h-3.5" />
                <span>Galeriku</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectSection('albums')}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'albums'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800/70'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Album</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectSection('favorites')}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'favorites'
                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300'
                    : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800/70'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
                <span>Favorit</span>
              </button>
            </nav>
          </div>

          {/* Center: Desktop Search */}
          <div className="hidden md:flex flex-1 max-w-sm mx-4">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Cari judul foto atau album"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari judul foto atau album..."
                className="w-full rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-100/80 dark:bg-neutral-900 pl-9 pr-3 py-1.5 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-indigo-400 focus:bg-white dark:focus:bg-neutral-950 focus:outline-none transition-colors"
              />
            </div>
          </div>

          {/* Right: Actions & Menu Dropdown */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Mobile search toggle */}
            <button
              type="button"
              aria-label="Cari foto"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl text-stone-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
            >
              {mobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </button>

            <PWAInstallButton variant="pill" />

            <button
              type="button"
              onClick={onOpenGoogleDrive}
              title={driveActive ? 'Google Drive Workspace Terhubung' : 'Google Drive Auto-Sync'}
              className={`hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                driveActive
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-200 hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Drive</span>
              {driveActive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
            </button>

            {(currentUser || isAdmin) && onOpenActivityLog && (
              <button
                type="button"
                onClick={onOpenActivityLog}
                title="Log Aktivitas Workspace"
                className="hidden lg:inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
              >
                <History className="w-3.5 h-3.5 text-indigo-500" />
                <span>Aktivitas</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenShare}
              title="Bagikan via Link & QR"
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Bagikan</span>
            </button>

            {currentUser ? (
              <button
                ref={profileToggleRef}
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((v) => !v)}
                className="hidden sm:inline-flex h-9 items-center gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-stone-800 dark:text-stone-100 hover:border-indigo-300 transition-colors max-w-[160px] shrink-0"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.name}
                    className="h-5 w-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white shrink-0">
                    {currentUser.name.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="truncate">{currentUser.name}</span>
              </button>
            ) : (
              onOpenAuth && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Masuk</span>
                </button>
              )
            )}

            {/* Menu Dropdown (Flipbook, Kolase, Share, PWA, User/Admin, Theme) */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((v) => !v)}
                className={`inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  menuOpen
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Menu className="w-4 h-4" />
                <span>Menu</span>
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-1.5 shadow-2xl z-50"
                >
                  {currentUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenProfile?.();
                      }}
                      className="w-full text-left px-2.5 py-2 mb-1 rounded-xl bg-stone-50 dark:bg-neutral-950 border border-stone-200/70 dark:border-neutral-800 hover:border-indigo-300 dark:hover:border-indigo-800 transition-colors"
                    >
                      <p className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                        {currentUser.name}
                      </p>
                      <p className="truncate text-[11px] text-stone-500 dark:text-neutral-400">
                        {currentUser.email}
                      </p>
                      <span className="mt-0.5 inline-block text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                        Profil &amp; Ubah Sandi
                      </span>
                    </button>
                  ) : (
                    onOpenAuth && (
                      <div className="grid grid-cols-2 gap-1.5 p-1 mb-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenAuth('login');
                          }}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Masuk</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenAuth('register');
                          }}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 px-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Daftar</span>
                        </button>
                      </div>
                    )
                  )}
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                    Kreatif & Berbagi
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenFlipbook();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                  >
                    <BookOpen className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span>Buka Flipbook</span>
                  </button>
                  {canEditPhotos && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenCollage();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                    >
                      <LayoutGrid className="w-4 h-4 shrink-0 text-pink-600 dark:text-pink-400" />
                      <span>Studio Kolase</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenShare();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                  >
                    <QrCode className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Bagikan Link & QR</span>
                  </button>

                  {(canContribute || isAdmin || currentUser) && (
                    <>
                      <div className="my-1 border-t border-stone-200 dark:border-neutral-800" />
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                        Kelola Galeri
                      </div>
                      {canContribute && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onOpenUpload();
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                          >
                            <Upload className="w-4 h-4 shrink-0 text-indigo-500" />
                            <span>Unggah Foto</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onOpenCreateAlbum();
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                          >
                            <FolderPlus className="w-4 h-4 shrink-0 text-amber-500" />
                            <span>Buat Album Baru</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenGoogleDrive();
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                      >
                        <span className="flex items-center gap-2.5">
                          <Cloud className="w-4 h-4 text-sky-500" />
                          <span>Google Drive Sync</span>
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            driveActive
                              ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                              : 'bg-stone-100 dark:bg-neutral-800 text-stone-500 dark:text-neutral-400'
                          }`}
                        >
                          {driveActive ? 'Aktif' : 'Info'}
                        </span>
                      </button>

                      {(currentUser || isAdmin) && onOpenActivityLog && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenActivityLog();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                        >
                          <History className="w-4 h-4 shrink-0 text-indigo-500" />
                          <span>Log Aktivitas</span>
                        </button>
                      )}
                    </>
                  )}

                  <div className="my-1 border-t border-stone-200 dark:border-neutral-800" />
                  <PWAInstallButton variant="menu-item" onActionDone={() => setMenuOpen(false)} />

                  <button
                    type="button"
                    onClick={() => {
                      onToggleTheme();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                  >
                    {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
                    <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
                  </button>

                  {isAdmin ? (
                    <>
                      {onOpenTrash && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenTrash();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                        >
                          <Trash2 className="w-4 h-4 text-rose-500" />
                          <span>Tempat Sampah</span>
                        </button>
                      )}
                      {onOpenAdminSettings && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenAdminSettings();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                        >
                          <Settings className="w-4 h-4 text-indigo-500" />
                          <span>Keamanan & Pengaturan</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onLogoutAdmin();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Keluar Mode Admin</span>
                      </button>
                    </>
                  ) : (
                    canOpenAdminLogin && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenAdminLogin();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                      >
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        <span>Masuk Admin</span>
                      </button>
                    )
                  )}

                  {onOpenLegal && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenLegal();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-600 dark:text-neutral-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
                    >
                      <ShieldCheck className="w-4 h-4 text-stone-400" />
                      <span>Privasi &amp; Ketentuan</span>
                    </button>
                  )}

                  {currentUser && onLogoutUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogoutUser();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Keluar Akun</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Mobile Search Bar */}
        {mobileSearchOpen && (
          <div className="pb-2.5 md:hidden">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Cari foto atau album"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                autoFocus
                placeholder="Cari foto atau album..."
                className="w-full rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-100 dark:bg-neutral-900 pl-9 pr-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
