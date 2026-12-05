import {
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FolderLock,
  Grid2X2,
  Heart,
  Layers,
  Lock,
  Moon,
  Music2,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PhotoItem } from '../types/gallery';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  isDark: boolean;
  canExploreDemo: boolean;
  isSignedIn: boolean;
  galleryPhotos?: PhotoItem[];
  totalPhotos?: number;
  totalAlbums?: number;
  isLoadingGallery?: boolean;
  onToggleTheme: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onEnterGallery: () => void;
  onSelectPhoto?: (photo: PhotoItem) => void;
  onOpenLegal: (tab: 'privacy' | 'terms') => void;
}

interface ShowcasePhotoItem {
  id: string;
  url: string;
  thumbUrl: string;
  title: string;
  album: string;
  date: string;
  exif: string;
  caption: string;
  isFavorite: boolean;
  isSyncedDrive: boolean;
  sourcePhoto?: PhotoItem;
}

const FALLBACK_SHOWCASE_PHOTOS: ShowcasePhotoItem[] = [
  {
    id: 'golden-bloom',
    url: '/samples/golden-bloom.jpg',
    thumbUrl: '/samples/golden-bloom.jpg',
    title: 'Peony di Jendela Pagi',
    album: 'Momen Hangat',
    date: '02 Des 2026',
    exif: '50mm · f/2.0 · 1/320s · ISO 100',
    caption: 'Cahaya matahari pagi menyentuh kelopak peony lembut dan vas keramik.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'coastal-sunset',
    url: '/samples/coastal-sunset.jpg',
    thumbUrl: '/samples/coastal-sunset.jpg',
    title: 'Langit Aprikot di Tebing',
    album: 'Senja di Pesisir',
    date: '19 Nov 2026',
    exif: '35mm · f/2.8 · 1/500s · ISO 200',
    caption: 'Ombak biru lembut bertemu cahaya senja keemasan di ufuk barat.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'garden-picnic',
    url: '/samples/garden-picnic.jpg',
    thumbUrl: '/samples/garden-picnic.jpg',
    title: 'Piknik Padang Bunga',
    album: 'Momen Hangat',
    date: '01 Des 2026',
    exif: '28mm · f/2.2 · 1/250s · ISO 125',
    caption: 'Sore yang damai bersama keranjang rotan, stroberi segar, dan pita sutra.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'mountain-mist',
    url: '/samples/mountain-mist.jpg',
    thumbUrl: '/samples/mountain-mist.jpg',
    title: 'Kabut Fajar Pegunungan',
    album: 'Jejak Perjalanan',
    date: '22 Okt 2026',
    exif: '70mm · f/4.0 · 1/640s · ISO 160',
    caption: 'Sinar pertama pagi menembus kabut pinus di jalur perbukitan.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'coffee-morning',
    url: '/samples/coffee-morning.jpg',
    thumbUrl: '/samples/coffee-morning.jpg',
    title: 'Latte & Jurnal Pagi',
    album: 'Momen Hangat',
    date: '08 Nov 2026',
    exif: '40mm · f/1.8 · 1/200s · ISO 100',
    caption: 'Ritual pagi tenang dengan es kopi susu, croissant hangat, dan kamomil.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'twilight-lanterns',
    url: '/samples/twilight-lanterns.jpg',
    thumbUrl: '/samples/twilight-lanterns.jpg',
    title: 'Lentera Lorong Senja',
    album: 'Diari Pribadi',
    date: '18 Sep 2026',
    exif: '50mm · f/1.4 · 1/60s · ISO 800',
    caption: 'Pantulan hangat lentera kertas di jalan batu yang basah selepas hujan.',
    isFavorite: true,
    isSyncedDrive: true,
  },
];

function formatPhotoDate(dateStr?: string | null): string {
  if (!dateStr) return 'Baru diunggah';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return 'Baru diunggah';
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatPhotoExif(photo: PhotoItem): string {
  const parts: string[] = [];
  const exif = photo.exif;
  if (exif?.focalLength) parts.push(`${Math.round(exif.focalLength)}mm`);
  if (exif?.fNumber) parts.push(`f/${exif.fNumber}`);
  if (exif?.exposureTime) {
    const exp = String(exif.exposureTime).trim();
    parts.push(exp.endsWith('s') ? exp : `${exp}s`);
  }
  if (exif?.iso) parts.push(`ISO ${exif.iso}`);
  if (parts.length > 0) return parts.join(' · ');

  const fallbackParts: string[] = [];
  if (exif?.model) fallbackParts.push(exif.model);
  if (photo.width && photo.height) fallbackParts.push(`${photo.width}×${photo.height}px`);
  if (photo.mimeType) fallbackParts.push(photo.mimeType.replace(/^image\//i, '').toUpperCase());
  return fallbackParts.length > 0 ? fallbackParts.join(' · ') : 'Foto Galeri Resolusi Asli';
}

const FEATURE_CARDS = [
  {
    icon: BookOpen,
    accent: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300',
    title: 'Flipbook 3D Bermusik',
    description:
      'Baca koleksi foto layaknya buku cetak nyata dengan 6 tema kertas, animasi balik halaman, dan 4 musik ambient Web Audio tanpa file eksternal.',
    tag: '6 Tema + 4 Musik',
  },
  {
    icon: Grid2X2,
    accent: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
    title: 'Studio Kolase 50 Template',
    description:
      'Pilih template romantis, polaroid, filmstrip, hingga editorial. Geser & zoom tiap slot secara presisi lalu ekspor siap cetak atau bagikan.',
    tag: '50 Template Kanvas',
  },
  {
    icon: FolderLock,
    accent: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
    title: 'Album Bertingkat & Privat',
    description:
      'Susun sub-album bersarang tanpa batas, kunci album sensitif dengan kode akses pribadi, dan bagikan secara selektif lewat tautan atau QR Code.',
    tag: 'Kode Akses & QR',
  },
  {
    icon: SlidersHorizontal,
    accent: 'bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300',
    title: 'Editor Cepat & EXIF Native',
    description:
      'Sesuaikan pencahayaan, kontras, kehangatan, vignette, rotasi, dan crop multi-rasio langsung di peramban dengan pembacaan EXIF kamera otomatis.',
    tag: '8 Preset Warna',
  },
  {
    icon: Cloud,
    accent: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
    title: 'Sinkron Google Drive 2-Arah',
    description:
      'Folder album dan media tersinkron otomatis ke folder GALERIKU di Google Drive Anda sendiri dengan dukungan unggahan resumable hingga 45 MB.',
    tag: 'Auto-Backup Cloud',
  },
  {
    icon: Smartphone,
    accent: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
    title: 'PWA & Akses Cepat',
    description:
      'Pasang langsung ke layar utama ponsel atau desktop untuk pengalaman layar penuh, tampilan linimasa bulanan, serta unduh arsip ZIP massal.',
    tag: 'Installable PWA',
  },
];

type PreviewTab = 'flipbook' | 'collage' | 'vault';

export function LandingPage({
  isDark,
  canExploreDemo,
  isSignedIn,
  galleryPhotos = [],
  totalPhotos = 0,
  totalAlbums = 0,
  isLoadingGallery = false,
  onToggleTheme,
  onOpenAuth,
  onEnterGallery,
  onSelectPhoto,
  onOpenLegal,
}: LandingPageProps) {
  const [previewTab, setPreviewTab] = useState<PreviewTab>('flipbook');
  const [bookIndex, setBookIndex] = useState(0);
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set());

  const liveShowcasePhotos = useMemo<ShowcasePhotoItem[]>(() => {
    const items: ShowcasePhotoItem[] = [];
    for (const p of galleryPhotos) {
      if (p.mediaType === 'video' || !p.url || brokenIds.has(p.id)) continue;
      items.push({
        id: p.id,
        url: p.url,
        thumbUrl: p.thumbUrl || p.url,
        title: p.title || 'Tanpa Judul',
        album: p.albumName || 'Galeri Utama',
        date: formatPhotoDate(p.takenAt || p.createdAt),
        exif: formatPhotoExif(p),
        caption: p.caption?.trim() || `Diunggah pada ${formatPhotoDate(p.takenAt || p.createdAt)}`,
        isFavorite: Boolean(p.isFavorite),
        isSyncedDrive: Boolean(p.driveFileId),
        sourcePhoto: p,
      });
    }
    return items;
  }, [galleryPhotos, brokenIds]);

  const isUsingLivePhotos = liveShowcasePhotos.length > 0;
  const showcasePhotos = isUsingLivePhotos ? liveShowcasePhotos : FALLBACK_SHOWCASE_PHOTOS;
  const gridPhotos = showcasePhotos.slice(0, 12);
  const showInitialSkeleton = isLoadingGallery && !isUsingLivePhotos;

  useEffect(() => {
    setBookIndex((prev) => (prev >= showcasePhotos.length ? 0 : prev));
  }, [showcasePhotos.length]);

  const safeBookIndex = bookIndex % showcasePhotos.length;
  const leftPhoto = showcasePhotos[safeBookIndex];
  const rightPhoto =
    showcasePhotos.length > 1
      ? showcasePhotos[(safeBookIndex + 1) % showcasePhotos.length]
      : leftPhoto;

  const collagePrimary = showcasePhotos[0];
  const collageTop = showcasePhotos[1 % showcasePhotos.length];
  const collageBottom = showcasePhotos[2 % showcasePhotos.length];
  const vaultBackdrop = showcasePhotos[showcasePhotos.length - 1];

  const markPhotoBroken = (id: string) => {
    if (!isUsingLivePhotos) return;
    setBrokenIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handlePrevSpread = () => {
    setBookIndex((prev) => (prev - 1 + showcasePhotos.length) % showcasePhotos.length);
  };

  const handleNextSpread = () => {
    setBookIndex((prev) => (prev + 1) % showcasePhotos.length);
  };

  const canOpenPhotos = Boolean(isSignedIn || canExploreDemo);
  const displayedTotalPhotos = isUsingLivePhotos ? Math.max(totalPhotos, liveShowcasePhotos.length) : 0;

  return (
    <div className="min-h-[100dvh] bg-stone-50 dark:bg-neutral-950 text-stone-900 dark:text-stone-100 selection:bg-indigo-500/20">
      {/* Sticky Editorial Navigation */}
      <header className="sticky top-0 z-40 border-b border-stone-200/80 dark:border-neutral-800/80 bg-stone-50/85 dark:bg-neutral-950/85 backdrop-blur-xl pt-safe">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <a
            href="#beranda"
            className="flex items-center gap-2.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-pink-500 text-white shadow-sm">
              <Camera className="w-4 h-4" />
            </span>
            <span className="font-editorial text-xl font-bold tracking-tight text-stone-900 dark:text-white">
              GALERIKU
            </span>
          </a>

          <nav aria-label="Navigasi Landing Page" className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-600 dark:text-neutral-300">
            <a href="#fitur" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Fitur
            </a>
            <a href="#studio" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Kurasi Studio
            </a>
            <a href="#privasi" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              Privasi &amp; Drive
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="pill" />

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-600 dark:text-neutral-300 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
            </button>

            {isSignedIn ? (
              <button
                type="button"
                onClick={onEnterGallery}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors"
              >
                <span>Buka Galeri</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex h-9 items-center rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3.5 text-xs sm:text-sm font-semibold text-stone-800 dark:text-stone-100 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-white hover:bg-indigo-600 dark:hover:bg-indigo-400 px-4 text-xs sm:text-sm font-semibold text-white dark:text-neutral-950 transition-colors"
                >
                  <span>Mulai Gratis</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="beranda">
        {/* Editorial Hero Section */}
        <section className="relative overflow-hidden border-b border-stone-200/70 dark:border-neutral-800/70">
          {/* Subtle atmospheric backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(99,102,241,0.10),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(244,114,182,0.08),transparent_50%)] dark:bg-[radial-gradient(ellipse_at_top_right,rgba(99,102,241,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(244,114,182,0.10),transparent_50%)]"
          />

          <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-12 pb-16 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left: Editorial Copy & CTAs */}
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 dark:border-indigo-900/70 bg-white/80 dark:bg-neutral-900/80 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 shadow-xs backdrop-blur-sm">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Galeri Foto Pribadi · Flipbook 3D · Studio Kolase</span>
                </div>

                <h1 className="font-editorial text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight leading-[1.08] text-stone-900 dark:text-white [text-wrap:balance]">
                  Ruang elegan untuk merawat setiap{' '}
                  <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 bg-clip-text text-transparent">
                    kenangan berharga
                  </span>
                  .
                </h1>

                <p className="max-w-xl text-base sm:text-lg leading-relaxed text-stone-600 dark:text-neutral-300">
                  GALERIKU menyatukan arsip album bertingkat, Flipbook 3D bermusik latar, Studio Kolase 50
                  template, editor foto cepat, dan cadangan Google Drive 2-arah dalam satu aplikasi web yang
                  cepat dan privat.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {isSignedIn ? (
                    <button
                      type="button"
                      onClick={onEnterGallery}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-6 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-all hover:-translate-y-0.5"
                    >
                      <span>Masuk ke Galeri Anda</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('register')}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-6 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition-all hover:-translate-y-0.5"
                      >
                        <span>Buat Galeri Gratis</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      {canExploreDemo ? (
                        <button
                          type="button"
                          onClick={onEnterGallery}
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-indigo-400 dark:hover:border-indigo-600 px-5 text-sm font-semibold text-stone-800 dark:text-stone-100 transition-colors"
                        >
                          <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>Jelajahi Demo Galeri</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenAuth('login')}
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-indigo-400 dark:hover:border-indigo-600 px-5 text-sm font-semibold text-stone-800 dark:text-stone-100 transition-colors"
                        >
                          <span>Sudah Punya Akun? Masuk</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Concise Metric Strip */}
                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-stone-200/80 dark:border-neutral-800/80 max-w-md">
                  <div>
                    <p className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-white">
                      {isUsingLivePhotos ? displayedTotalPhotos : '50+'}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-neutral-400">
                      {isUsingLivePhotos ? 'Foto di Galeri' : 'Template Kolase'}
                    </p>
                  </div>
                  <div>
                    <p className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-white">
                      {isUsingLivePhotos && totalAlbums > 0 ? totalAlbums : '6 Tema'}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-neutral-400">
                      {isUsingLivePhotos && totalAlbums > 0 ? 'Album Tersusun' : 'Flipbook 3D & Audio'}
                    </p>
                  </div>
                  <div>
                    <p className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-white">2-Arah</p>
                    <p className="text-xs text-stone-500 dark:text-neutral-400">Sync Google Drive</p>
                  </div>
                </div>
              </div>

              {/* Right: Interactive Live Studio Preview */}
              <div className="lg:col-span-6">
                <div className="rounded-3xl border border-stone-200/90 dark:border-neutral-800 bg-white/90 dark:bg-neutral-900/90 p-3 sm:p-4 shadow-2xl shadow-stone-900/8 dark:shadow-black/50 backdrop-blur-xl">
                  {/* Preview Mode Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-stone-200/80 dark:border-neutral-800">
                    <div className="inline-flex rounded-xl bg-stone-100 dark:bg-neutral-950 p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('flipbook')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                          previewTab === 'flipbook'
                            ? 'bg-white dark:bg-neutral-800 text-indigo-600 dark:text-indigo-300 shadow-xs'
                            : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Flipbook 3D</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('collage')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                          previewTab === 'collage'
                            ? 'bg-white dark:bg-neutral-800 text-rose-600 dark:text-rose-300 shadow-xs'
                            : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        <Grid2X2 className="w-3.5 h-3.5" />
                        <span>Kolase</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('vault')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                          previewTab === 'vault'
                            ? 'bg-white dark:bg-neutral-800 text-amber-600 dark:text-amber-300 shadow-xs'
                            : 'text-stone-600 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        <FolderLock className="w-3.5 h-3.5" />
                        <span>Privat &amp; QR</span>
                      </button>
                    </div>

                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      {isUsingLivePhotos ? 'Langsung dari Galeri' : 'Pratinjau Interaktif'}
                    </span>
                  </div>

                  {/* Tab 1: Interactive 2-Page Book Spread */}
                  {previewTab === 'flipbook' && (
                    <div className="space-y-3">
                      <div className="relative rounded-2xl bg-gradient-to-br from-stone-900 via-neutral-900 to-stone-800 p-3 sm:p-5 overflow-hidden">
                        <div className="grid grid-cols-2 gap-0.5 rounded-xl overflow-hidden shadow-2xl border border-amber-100/20 bg-[#f8f3ea] text-stone-800">
                          {/* Left Page */}
                          <div className="p-2.5 sm:p-4 flex flex-col justify-between bg-[#fbf7f0] shadow-[inset_-14px_0_24px_-12px_rgba(0,0,0,0.22)]">
                            <div className="aspect-[4/5] w-full overflow-hidden rounded-lg bg-stone-200">
                              {showInitialSkeleton ? (
                                <div className="h-full w-full animate-pulse bg-stone-300/80" />
                              ) : (
                                <img
                                  src={leftPhoto.url}
                                  alt={leftPhoto.title}
                                  onError={() => markPhotoBroken(leftPhoto.id)}
                                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                                />
                              )}
                            </div>
                            <div className="pt-2.5">
                              <p className="font-editorial text-xs sm:text-sm font-bold text-stone-900 truncate">
                                {showInitialSkeleton ? 'Memuat galeri...' : leftPhoto.title}
                              </p>
                              <p className="text-[10px] text-stone-500 truncate">
                                {showInitialSkeleton ? 'Menyinkronkan foto' : `${leftPhoto.date} · ${leftPhoto.album}`}
                              </p>
                            </div>
                          </div>

                          {/* Right Page */}
                          <div className="p-2.5 sm:p-4 flex flex-col justify-between bg-[#f8f2e7] shadow-[inset_14px_0_24px_-12px_rgba(0,0,0,0.22)]">
                            <div className="aspect-[4/5] w-full overflow-hidden rounded-lg bg-stone-200">
                              {showInitialSkeleton ? (
                                <div className="h-full w-full animate-pulse bg-stone-300/80" />
                              ) : (
                                <img
                                  src={rightPhoto.url}
                                  alt={rightPhoto.title}
                                  onError={() => markPhotoBroken(rightPhoto.id)}
                                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                                />
                              )}
                            </div>
                            <div className="pt-2.5">
                              <p className="font-editorial text-xs sm:text-sm font-bold text-stone-900 truncate">
                                {showInitialSkeleton ? 'Memuat galeri...' : rightPhoto.title}
                              </p>
                              <p className="text-[10px] text-stone-500 truncate">
                                {showInitialSkeleton ? 'Menyinkronkan foto' : `${rightPhoto.date} · ${rightPhoto.album}`}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Flipbook Bottom Bar */}
                        <div className="mt-3 flex items-center justify-between gap-2 text-white/85 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 backdrop-blur-sm">
                            <Music2 className="w-3.5 h-3.5 text-indigo-300" />
                            <span>Piano Senja · Web Audio</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handlePrevSpread}
                              aria-label="Halaman sebelumnya"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="px-1.5 font-mono text-[11px]">
                              {safeBookIndex + 1}/{showcasePhotos.length}
                            </span>
                            <button
                              type="button"
                              onClick={handleNextSpread}
                              aria-label="Halaman berikutnya"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab 2: Collage Studio Preview */}
                  {previewTab === 'collage' && (
                    <div className="rounded-2xl bg-gradient-to-br from-rose-50 via-amber-50/70 to-indigo-50 dark:from-neutral-950 dark:via-neutral-900 dark:to-indigo-950/40 p-4 sm:p-5 border border-rose-200/60 dark:border-neutral-800">
                      <div className="mx-auto max-w-sm rounded-2xl bg-white dark:bg-neutral-900 p-3.5 shadow-xl border border-stone-200/80 dark:border-neutral-800">
                        <p className="text-center font-editorial italic text-sm font-semibold text-stone-800 dark:text-stone-100 mb-2.5">
                          {isUsingLivePhotos ? `~ ${collagePrimary.album} ~` : '~ Cerita Akhir Pekan ~'}
                        </p>
                        <div className="grid grid-cols-12 gap-2">
                          <div className="col-span-7 aspect-[4/5] overflow-hidden rounded-t-full rounded-b-xl bg-stone-200 dark:bg-neutral-800">
                            {showInitialSkeleton ? (
                              <div className="h-full w-full animate-pulse bg-stone-300/80 dark:bg-neutral-700" />
                            ) : (
                              <img
                                src={collagePrimary.thumbUrl}
                                alt={collagePrimary.title}
                                onError={() => markPhotoBroken(collagePrimary.id)}
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="col-span-5 flex flex-col gap-2">
                            <div className="flex-1 overflow-hidden rounded-xl bg-stone-200 dark:bg-neutral-800">
                              {showInitialSkeleton ? (
                                <div className="h-full w-full animate-pulse bg-stone-300/80 dark:bg-neutral-700" />
                              ) : (
                                <img
                                  src={collageTop.thumbUrl}
                                  alt={collageTop.title}
                                  onError={() => markPhotoBroken(collageTop.id)}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="flex-1 overflow-hidden rounded-xl bg-stone-200 dark:bg-neutral-800">
                              {showInitialSkeleton ? (
                                <div className="h-full w-full animate-pulse bg-stone-300/80 dark:bg-neutral-700" />
                              ) : (
                                <img
                                  src={collageBottom.thumbUrl}
                                  alt={collageBottom.title}
                                  onError={() => markPhotoBroken(collageBottom.id)}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between text-[10px] text-stone-500 dark:text-neutral-400">
                          <span>Template #14 · Editorial Arch</span>
                          <span className="font-semibold text-rose-600 dark:text-rose-400">PNG 2400px</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab 3: Private Vault & EXIF Preview */}
                  {previewTab === 'vault' && (
                    <div className="rounded-2xl bg-stone-100 dark:bg-neutral-950 p-4 sm:p-5 space-y-3 border border-stone-200/80 dark:border-neutral-800">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-white dark:bg-neutral-900 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              <Lock className="w-3 h-3" />
                              Album Privat
                            </span>
                            <QrCode className="w-4 h-4 text-stone-400" />
                          </div>
                          <div className="relative h-28 rounded-lg overflow-hidden bg-stone-900 flex flex-col items-center justify-center text-white">
                            {!showInitialSkeleton && (
                              <img
                                src={vaultBackdrop.thumbUrl}
                                alt=""
                                onError={() => markPhotoBroken(vaultBackdrop.id)}
                                className="absolute inset-0 h-full w-full object-cover opacity-30 blur-md scale-110"
                              />
                            )}
                            <FolderLock className="relative w-7 h-7 text-amber-400 mb-1" />
                            <span className="relative text-xs font-semibold">Diari Pribadi</span>
                            <span className="relative text-[10px] text-white/75">Dilindungi Kode Akses</span>
                          </div>
                        </div>

                        <div className="rounded-xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 flex flex-col justify-between space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                              Metadata EXIF &amp; Drive
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              <Cloud className="w-3 h-3" />
                              {leftPhoto.isSyncedDrive ? 'Tersinkron' : 'Siap Sync'}
                            </span>
                          </div>
                          <div className="space-y-1.5 text-[11px] text-stone-600 dark:text-neutral-400">
                            <p className="font-medium text-stone-900 dark:text-stone-100 truncate">{leftPhoto.title}</p>
                            <p className="font-mono text-[10px] bg-stone-100 dark:bg-neutral-800 rounded-md px-2 py-1 truncate">
                              {leftPhoto.exif}
                            </p>
                            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 pt-1">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>Tautan media bertanda tangan HMAC</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bento Feature Section */}
        <section id="fitur" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="max-w-2xl mb-12 space-y-3">
            <p className="text-xs font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
              Dirancang Untuk Cerita Visual
            </p>
            <h2 className="font-editorial text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 dark:text-white [text-wrap:balance]">
              Semua alat galeri modern dalam satu ruang yang tenang.
            </h2>
            <p className="text-sm sm:text-base text-stone-600 dark:text-neutral-400 leading-relaxed">
              Dari mengorganisir ribuan foto dalam album bertingkat hingga merangkainya menjadi buku digital dan
              kolase siap cetak — tanpa berpindah aplikasi.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURE_CARDS.map((feat) => {
              const Icon = feat.icon;
              return (
                <article
                  key={feat.title}
                  className="group rounded-2xl border border-stone-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-xs hover:shadow-md hover:border-indigo-300 dark:hover:border-indigo-800 transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${feat.accent}`}>
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="rounded-full border border-stone-200 dark:border-neutral-800 px-2.5 py-0.5 text-[11px] font-medium text-stone-500 dark:text-neutral-400">
                        {feat.tag}
                      </span>
                    </div>
                    <h3 className="font-editorial text-xl font-bold text-stone-900 dark:text-white">
                      {feat.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-stone-600 dark:text-neutral-400">
                      {feat.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Curated Gallery Showcase Strip */}
        <section
          id="studio"
          className="border-y border-stone-200/80 dark:border-neutral-800/80 bg-white/70 dark:bg-neutral-900/40 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div className="space-y-2 max-w-xl">
                <p className="text-xs font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400">
                  {isUsingLivePhotos ? 'Koleksi Langsung Dari Galeri' : 'Kurasi Tampilan Galeri'}
                </p>
                <h2 className="font-editorial text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 dark:text-white">
                  {isUsingLivePhotos
                    ? 'Foto terbaru di galeri Anda.'
                    : 'Foto Anda tampil seperti pameran seni.'}
                </h2>
                {isUsingLivePhotos && (
                  <p className="text-xs sm:text-sm text-stone-500 dark:text-neutral-400">
                    Menampilkan {gridPhotos.length} dari {displayedTotalPhotos} foto yang tersimpan di galeri bersama.
                  </p>
                )}
              </div>
              {canOpenPhotos && (
                <button
                  type="button"
                  onClick={onEnterGallery}
                  className="inline-flex h-10 items-center gap-2 self-start sm:self-auto rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 text-xs sm:text-sm font-semibold text-stone-800 dark:text-stone-100 hover:border-indigo-400 transition-colors"
                >
                  <span>
                    {isUsingLivePhotos
                      ? `Buka Semua Foto (${displayedTotalPhotos})`
                      : 'Lihat Galeri Contoh'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>

            {showInitialSkeleton ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[4/5] rounded-2xl bg-stone-200/80 dark:bg-neutral-800/80 animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5">
                {gridPhotos.map((item) => {
                  const isInteractive = Boolean(item.sourcePhoto && onSelectPhoto && canOpenPhotos);
                  return (
                    <figure
                      key={item.id}
                      role={isInteractive ? 'button' : undefined}
                      tabIndex={isInteractive ? 0 : undefined}
                      onClick={() => {
                        if (isInteractive && item.sourcePhoto && onSelectPhoto) {
                          onSelectPhoto(item.sourcePhoto);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (isInteractive && item.sourcePhoto && onSelectPhoto && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onSelectPhoto(item.sourcePhoto);
                        }
                      }}
                      className={`group relative overflow-hidden rounded-2xl bg-stone-200 dark:bg-neutral-800 aspect-[4/5] shadow-sm ${
                        isInteractive
                          ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'
                          : ''
                      }`}
                    >
                      <img
                        src={item.thumbUrl}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        onError={() => markPhotoBroken(item.id)}
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                      {item.isSyncedDrive && isUsingLivePhotos && (
                        <span
                          title="Tersinkron ke Google Drive"
                          className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-medium text-emerald-300 backdrop-blur-md"
                        >
                          <Cloud className="w-3 h-3" />
                          <span className="hidden sm:inline">Drive</span>
                        </span>
                      )}
                      <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3.5 sm:p-4 text-white">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-white/80 truncate">
                            {item.album}
                          </span>
                          {item.isFavorite && (
                            <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400 shrink-0" />
                          )}
                        </div>
                        <p className="mt-0.5 font-editorial text-sm sm:text-base font-bold leading-snug truncate">
                          {item.title}
                        </p>
                        <p className="hidden sm:block mt-1 text-xs text-white/75 line-clamp-1">{item.caption}</p>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Privacy, Roles & Cloud Ownership Section */}
        <section id="privasi" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-5">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                Privasi &amp; Kendali Penuh
              </p>
              <h2 className="font-editorial text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 dark:text-white [text-wrap:balance]">
                Kenangan Anda tetap milik Anda — aman, rapi, dan terkendali.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-stone-600 dark:text-neutral-400">
                GALERIKU dirancang untuk keluarga, komunitas, maupun fotografer yang menginginkan galeri pribadi
                tanpa algoritma sosial media atau iklan. Atur siapa yang bisa melihat, mengunggah, atau mengelola
                album.
              </p>

              <ul className="space-y-3 pt-1">
                {[
                  'Album privat terkunci dengan kode akses ter-hash dan terisolasi penuh dari galeri publik.',
                  'Kontrol peran kolaborasi: Admin, Kontributor, dan Penonton dengan undangan QR berbatas waktu.',
                  'Integrasi Google Drive memakai scope drive.file — hanya mengakses folder GALERIKU yang Anda buat.',
                  'Tempat Sampah dengan pemulihan 1-klik serta ekspor cadangan metadata JSON kapan saja.',
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2.5">
                  <ShieldCheck className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white">Kunci Privasi Galeri</h3>
                  <p className="text-xs leading-relaxed text-stone-600 dark:text-neutral-400">
                    Aktifkan gerbang autentikasi agar seluruh galeri hanya dapat dibuka oleh akun terdaftar.
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2.5">
                  <Layers className="w-6 h-6 text-violet-600 dark:text-violet-400" />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white">Mode Server &amp; Browser</h3>
                  <p className="text-xs leading-relaxed text-stone-600 dark:text-neutral-400">
                    Berjalan mulus dengan server Node.js + SQLite atau fallback lokal IndexedDB + Firebase Auth.
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2.5">
                  <QrCode className="w-6 h-6 text-rose-600 dark:text-rose-400" />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white">Berbagi QR Instan</h3>
                  <p className="text-xs leading-relaxed text-stone-600 dark:text-neutral-400">
                    Bagikan album acara atau Flipbook langsung lewat kode QR dengan masa berlaku 24 jam hingga 30 hari.
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2.5">
                  <Cloud className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white">Sinkronisasi Real-Time</h3>
                  <p className="text-xs leading-relaxed text-stone-600 dark:text-neutral-400">
                    Pembaruan foto &amp; album langsung tampil ke semua anggota workspace lewat Server-Sent Events.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final Call-To-Action Banner */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pb-16 sm:pb-24">
          <div className="relative overflow-hidden rounded-3xl bg-neutral-900 dark:bg-neutral-900 border border-stone-800 px-6 py-12 sm:px-12 sm:py-16 text-center text-white shadow-2xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_center,rgba(99,102,241,0.35),transparent_60%),radial-gradient(circle_at_bottom_right,rgba(236,72,153,0.22),transparent_55%)]"
            />
            <div className="relative mx-auto max-w-2xl space-y-5">
              <h2 className="font-editorial text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight [text-wrap:balance]">
                Siap merapikan koleksi foto Anda hari ini?
              </h2>
              <p className="text-sm sm:text-base text-stone-300 leading-relaxed">
                Buat akun dalam hitungan detik, unggah momen favorit Anda, dan ubah menjadi Flipbook atau kolase
                yang siap dikenang selamanya.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {isSignedIn ? (
                  <button
                    type="button"
                    onClick={onEnterGallery}
                    className="inline-flex h-12 items-center gap-2 rounded-xl bg-white hover:bg-stone-100 px-6 text-sm font-semibold text-neutral-950 transition-colors"
                  >
                    <span>Buka Galeri Sekarang</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('register')}
                      className="inline-flex h-12 items-center gap-2 rounded-xl bg-white hover:bg-stone-100 px-6 text-sm font-semibold text-neutral-950 transition-colors"
                    >
                      <span>Daftar Gratis Sekarang</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login')}
                      className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/25 bg-white/10 hover:bg-white/15 px-6 text-sm font-semibold text-white backdrop-blur-sm transition-colors"
                    >
                      <span>Masuk ke Akun</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Editorial Footer */}
      <footer className="border-t border-stone-200 dark:border-neutral-800 bg-white/60 dark:bg-neutral-950 pb-safe">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500 dark:text-neutral-400">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 via-violet-600 to-pink-500 text-white">
              <Camera className="w-3.5 h-3.5" />
            </span>
            <span className="font-editorial text-sm font-bold text-stone-900 dark:text-stone-100">GALERIKU</span>
            <span>· Galeri Foto, Flipbook &amp; Studio Kolase</span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              Ketentuan Layanan
            </button>
            <a
              href="/privacy.html"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              Halaman Privasi Statis
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
