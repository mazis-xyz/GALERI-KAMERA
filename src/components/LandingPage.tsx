import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  Eye,
  FolderLock,
  Grid2X2,
  Heart,
  HelpCircle,
  Layers,
  Moon,
  Music2,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  UploadCloud,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface PhotoExif {
  focalLength?: number;
  fNumber?: number;
  exposureTime?: string | number;
  iso?: number;
  model?: string;
}

export interface PhotoItem {
  id: string;
  url: string;
  thumbUrl?: string;
  title?: string;
  albumName?: string;
  takenAt?: string | null;
  createdAt?: string | null;
  caption?: string;
  isFavorite?: boolean;
  driveFileId?: string;
  mediaType?: 'image' | 'video';
  width?: number;
  height?: number;
  mimeType?: string;
  exif?: PhotoExif;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/** Komponen tombol instalasi PWA mandiri dengan palet warna editorial serasi */
function PWAInstallButton({ variant = 'pill' }: { variant?: 'pill' | 'default' }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (isInstalled || !deferredPrompt) return null;

  const handleInstall = async () => {
    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;
      if (choiceResult.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } catch {
      // Abaikan pembatalan dialog PWA
    }
  };

  return (
    <button
      type="button"
      onClick={handleInstall}
      className={
        variant === 'pill'
          ? 'hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full border border-[#DED6CA] dark:border-[#2E2924] bg-[#F7F3EC]/90 dark:bg-[#1A1714]/90 px-3.5 text-xs font-medium text-[#2C251F] dark:text-[#EAE3D8] hover:border-[#B47B38] transition-colors'
          : 'inline-flex h-10 items-center gap-2 rounded-full bg-[#241E19] dark:bg-[#D49B4B] px-4 text-xs font-semibold text-[#FAF6F0] dark:text-[#171310] transition-colors'
      }
    >
      <Download className="w-3.5 h-3.5" />
      <span>Pasang Aplikasi</span>
    </button>
  );
}

export interface LandingPageProps {
  isDark?: boolean;
  isAdmin?: boolean;
  canExploreDemo?: boolean;
  isSignedIn?: boolean;
  galleryPhotos?: PhotoItem[];
  featuredPhotoIds?: string[];
  presetPhotoId?: string;
  totalPhotos?: number;
  totalAlbums?: number;
  isLoadingGallery?: boolean;
  onToggleTheme?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onEnterGallery?: () => void;
  onSelectPhoto?: (photo: PhotoItem) => void;
  onSaveLandingConfig?: (config: LandingPageCurationConfig) => Promise<void> | void;
  onOpenLegal?: (tab: 'privacy' | 'terms') => void;
}

export interface LandingPageCurationConfig {
  mode: 'auto' | 'manual';
  selectedPhotoIds: string[];
  presetPhotoId?: string;
  flipbookAutoPlay: boolean;
}

const LANDING_CURATION_STORAGE_KEY = 'galeri_kamera_landing_curation_v1';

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
    id: 'iceland-coast',
    url: 'https://images.unsplash.com/photo-1504829857797-ddff29c27927?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1504829857797-ddff29c27927?auto=format&fit=crop&w=700&q=80',
    title: 'Sunyi di Pesisir Hitam',
    album: 'Jejak Utara',
    date: '02 Des 2026',
    exif: '35mm · f/2.8 · 1/640s · ISO 100',
    caption: 'Kabut laut tipis menyelimuti karang vulkanik di tepi samudra yang tenang.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'couple-shore',
    url: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=700&q=80',
    title: 'Tawa di Tepi Tebing',
    album: 'Kisah Kita',
    date: '19 Nov 2026',
    exif: '50mm · f/1.8 · 1/800s · ISO 160',
    caption: 'Langkah ringan dan tawa lepas di bawah angin pesisir yang sejuk.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'golden-bloom',
    url: 'https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1526047932273-341f2a7631f9?auto=format&fit=crop&w=700&q=80',
    title: 'Peony di Jendela Pagi',
    album: 'Momen Hangat',
    date: '01 Des 2026',
    exif: '50mm · f/2.0 · 1/320s · ISO 100',
    caption: 'Cahaya matahari pagi menyentuh kelopak peony lembut dan vas keramik.',
    isFavorite: true,
    isSyncedDrive: true,
  },
  {
    id: 'mountain-mist',
    url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=700&q=80',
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
    url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=700&q=80',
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
    url: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=1000&q=85',
    thumbUrl: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=700&q=80',
    title: 'Lentera Lorong Senja',
    album: 'Diari Pribadi',
    date: '18 Sep 2026',
    exif: '50mm · f/1.4 · 1/60s · ISO 800',
    caption: 'Pantulan hangat lentera kertas di jalan batu yang basah selepas hujan.',
    isFavorite: true,
    isSyncedDrive: true,
  },
];

const NAV_LINKS = [
  { href: '#pameran', label: 'Pameran Foto' },
  { href: '#editor-preview', label: 'Uji Preset Warna' },
  { href: '#kolase-showcase', label: 'Studio Kolase' },
  { href: '#fitur', label: 'Fitur Studio' },
  { href: '#cara-kerja', label: 'Cara Kerja' },
  { href: '#faq', label: 'FAQ' },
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

type FlipDirection = 'next' | 'prev' | null;

/** Komponen animasi muncul saat di-scroll */
function Reveal({
  children,
  delay = 0,
  className = '',
  yOffset = 22,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  yOffset?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{
        transitionDelay: `${delay}ms`,
        transform: isVisible ? 'translate3d(0, 0, 0)' : `translate3d(0, ${yOffset}px, 0)`,
      }}
      className={`transition-all duration-700 ease-out will-change-transform ${
        isVisible ? 'opacity-100' : 'opacity-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Lembar foto full-bleed (edge-to-edge) seperti buku album fine-art dengan tone hangat serasi */
function AlbumPhotoSheet({
  photo,
  pageNumber,
  side,
  showSkeleton,
  onImageError,
}: {
  photo: ShowcasePhotoItem;
  pageNumber: number;
  side: 'left' | 'right';
  showSkeleton: boolean;
  onImageError: (id: string) => void;
}) {
  const isLeft = side === 'left';

  return (
    <div className="relative aspect-[3/4.2] w-full overflow-hidden select-none bg-[#1B1714] group/page">
      {showSkeleton ? (
        <div className="h-full w-full animate-pulse bg-[#2A241F]" />
      ) : (
        <img
          src={photo.url}
          alt={photo.title}
          draggable={false}
          onError={() => onImageError(photo.id)}
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover/page:scale-105"
        />
      )}

      {/* Bayangan lipatan halus di punggung buku */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 w-10 ${
          isLeft
            ? 'right-0 bg-gradient-to-l from-[#120F0C]/65 via-[#120F0C]/20 to-transparent'
            : 'left-0 bg-gradient-to-r from-[#120F0C]/65 via-[#120F0C]/20 to-transparent'
        }`}
      />

      {/* Info halus di sudut bawah saat di-hover */}
      {!showSkeleton && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#120F0C]/85 via-[#120F0C]/35 to-transparent p-3 sm:p-4 text-[#FAF6F0] opacity-0 group-hover/page:opacity-100 transition-opacity duration-300 ${
            isLeft ? 'text-left' : 'text-right'
          }`}
        >
          <p className="font-editorial text-sm sm:text-base font-semibold tracking-wide truncate">
            {photo.title}
          </p>
          <p className="text-[10px] text-[#E6DDD0]/80 truncate">
            Hal {String(pageNumber).padStart(2, '0')} · {photo.album}
          </p>
        </div>
      )}
    </div>
  );
}

export function LandingPage({
  isDark = false,
  isAdmin = false,
  canExploreDemo = true,
  isSignedIn = false,
  galleryPhotos = [],
  featuredPhotoIds,
  presetPhotoId: propPresetPhotoId,
  totalPhotos = 0,
  totalAlbums = 0,
  isLoadingGallery = false,
  onToggleTheme = () => {},
  onOpenAuth = () => {},
  onEnterGallery = () => {},
  onSelectPhoto,
  onSaveLandingConfig,
  onOpenLegal = () => {},
}: LandingPageProps) {
  const [bookIndex, setBookIndex] = useState(0);
  const [flipDirection, setFlipDirection] = useState<FlipDirection>(null);
  const [flipTargetSpread, setFlipTargetSpread] = useState<{
    left: ShowcasePhotoItem;
    right: ShowcasePhotoItem;
    leftPage: number;
    rightPage: number;
  } | null>(null);
  const [isAutoFlip, setIsAutoFlip] = useState(true);
  const [isFlipbookInView, setIsFlipbookInView] = useState(true);
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set());
  const [scrolled, setScrolled] = useState(false);

  // Admin Landing Page Curation State
  const [isAdminDrawerOpen, setIsAdminDrawerOpen] = useState(false);
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [adminSaveFeedback, setAdminSaveFeedback] = useState<string | null>(null);
  const [curationConfig, setCurationConfig] = useState<LandingPageCurationConfig>(() => {
    if (featuredPhotoIds && featuredPhotoIds.length > 0) {
      return {
        mode: 'manual',
        selectedPhotoIds: featuredPhotoIds,
        presetPhotoId: propPresetPhotoId,
        flipbookAutoPlay: true,
      };
    }
    try {
      const saved = window.localStorage.getItem(LANDING_CURATION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as LandingPageCurationConfig;
        if (parsed && Array.isArray(parsed.selectedPhotoIds)) {
          return parsed;
        }
      }
    } catch {
      // Abaikan jika localStorage tidak tersedia
    }
    return {
      mode: 'auto',
      selectedPhotoIds: [],
      presetPhotoId: propPresetPhotoId,
      flipbookAutoPlay: true,
    };
  });

  // Sinkronkan jika props dari server/parent berubah
  useEffect(() => {
    if (featuredPhotoIds && featuredPhotoIds.length > 0) {
      setCurationConfig((prev) => ({
        ...prev,
        mode: 'manual',
        selectedPhotoIds: featuredPhotoIds,
        presetPhotoId: propPresetPhotoId ?? prev.presetPhotoId,
      }));
    }
  }, [featuredPhotoIds, propPresetPhotoId]);

  useEffect(() => {
    setIsAutoFlip(curationConfig.flipbookAutoPlay);
  }, [curationConfig.flipbookAutoPlay]);

  // Interactive Before/After Preset Comparison Slider State
  const [splitPercent, setSplitPercent] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [activePreset, setActivePreset] = useState<'warm' | 'cinema' | 'bw'>('warm');
  const isDraggingSplitRef = useRef(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  // Interactive Studio Kolase Demo State
  const [collageLayout, setCollageLayout] = useState<'arch' | 'polaroid' | 'filmstrip' | 'grid4'>('arch');
  const [collagePaper] = useState<'ivory' | 'obsidian' | 'sand'>('ivory');
  const [collageGap] = useState<'tight' | 'airy'>('tight');
  const [collageCaption] = useState('Cerita Akhir Pekan');
  const [collageSlotOffsets, setCollageSlotOffsets] = useState<[number, number, number, number]>([0, 1, 2, 3]);

  // Interactive FAQ Accordion & Flipbook Micro-hint State
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [hasFlippedOnce, setHasFlippedOnce] = useState(false);

  // Subtle Web Audio Ambient Soundscape Toggle
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioIntervalRef = useRef<number | null>(null);

  // 3D Tilt state untuk Studio Preview
  const [tilt, setTilt] = useState({ rotateX: 0, rotateY: 0, glowX: 50, glowY: 50 });
  const previewCardRef = useRef<HTMLDivElement>(null);
  const flipLockRef = useRef(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Pantau visibilitas Flipbook agar shortcut keyboard panah hanya aktif saat terlihat di layar
  useEffect(() => {
    const el = previewCardRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsFlipbookInView(entry.isIntersecting);
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Bersihkan Web Audio saat komponen unmount
  useEffect(() => {
    return () => {
      if (audioIntervalRef.current) window.clearInterval(audioIntervalRef.current);
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    };
  }, []);

  const toggleAmbientMusic = () => {
    if (isAudioPlaying) {
      if (audioIntervalRef.current) window.clearInterval(audioIntervalRef.current);
      audioIntervalRef.current = null;
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      setIsAudioPlaying(false);
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const notes = [261.63, 329.63, 392.0, 493.88, 523.25, 392.0, 329.63, 293.66];
      let step = 0;

      const playNote = () => {
        if (!audioCtxRef.current) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(notes[step % notes.length], now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.04, now + 0.15);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.85);
        step += 1;
      };

      playNote();
      audioIntervalRef.current = window.setInterval(playNote, 1200);
      setIsAudioPlaying(true);
    } catch {
      // Abaikan jika browser memblokir audio
    }
  };

  const allValidLivePhotos = useMemo<ShowcasePhotoItem[]>(() => {
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const sorted = [...galleryPhotos].sort((a, b) => {
      const timeA = new Date(a.takenAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.takenAt || b.createdAt || 0).getTime();
      return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
    });

    const items: ShowcasePhotoItem[] = [];
    for (const p of sorted) {
      if (p.mediaType === 'video' || !p.url || brokenIds.has(p.id)) continue;
      if (seenIds.has(p.id) || seenUrls.has(p.url)) continue;
      seenIds.add(p.id);
      seenUrls.add(p.url);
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

  const liveShowcasePhotos = useMemo<ShowcasePhotoItem[]>(() => {
    if (curationConfig.mode === 'manual' && curationConfig.selectedPhotoIds.length > 0) {
      const pool = allValidLivePhotos.length > 0 ? allValidLivePhotos : FALLBACK_SHOWCASE_PHOTOS;
      const photoMap = new Map(pool.map((item) => [item.id, item]));
      const curated: ShowcasePhotoItem[] = [];
      for (const id of curationConfig.selectedPhotoIds) {
        const found = photoMap.get(id);
        if (found) curated.push(found);
      }
      if (curated.length > 0) return curated;
    }
    return allValidLivePhotos;
  }, [allValidLivePhotos, curationConfig]);

  const isUsingLivePhotos = liveShowcasePhotos.length > 0;
  const showcasePhotos = isUsingLivePhotos ? liveShowcasePhotos : FALLBACK_SHOWCASE_PHOTOS;

  // Pool seluruh foto yang tersedia untuk dipilih oleh Admin
  const adminAvailablePhotos = useMemo<ShowcasePhotoItem[]>(() => {
    return allValidLivePhotos.length > 0 ? allValidLivePhotos : FALLBACK_SHOWCASE_PHOTOS;
  }, [allValidLivePhotos]);

  const filteredAdminPhotos = useMemo(() => {
    const q = adminSearchQuery.trim().toLowerCase();
    if (!q) return adminAvailablePhotos;
    return adminAvailablePhotos.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.album.toLowerCase().includes(q) ||
        item.date.toLowerCase().includes(q)
    );
  }, [adminAvailablePhotos, adminSearchQuery]);

  // Pastikan Dinding Pameran hanya menampilkan maksimal 6 foto terbaru/terpilih yang unik & berbeda
  const gridPhotos = useMemo(() => {
    const unique: ShowcasePhotoItem[] = [];
    const usedKeys = new Set<string>();
    for (const item of showcasePhotos) {
      const key = `${item.id}::${item.url}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      unique.push(item);
      if (unique.length >= 6) break;
    }
    return unique;
  }, [showcasePhotos]);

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

  // Membalik lembar 2 halaman sekaligus (1 bukaan buku fisik) dengan animasi lembar dua sisi
  const triggerBookTurn = useCallback(
    (direction: 'next' | 'prev') => {
      if (flipLockRef.current || showcasePhotos.length <= 1) return;
      flipLockRef.current = true;

      const step = showcasePhotos.length >= 4 ? 2 : 1;
      const nextIdx =
        direction === 'next'
          ? (safeBookIndex + step) % showcasePhotos.length
          : (safeBookIndex - step + showcasePhotos.length) % showcasePhotos.length;

      const targetLeft = showcasePhotos[nextIdx];
      const targetRight =
        showcasePhotos.length > 1
          ? showcasePhotos[(nextIdx + 1) % showcasePhotos.length]
          : targetLeft;

      setFlipTargetSpread({
        left: targetLeft,
        right: targetRight,
        leftPage: nextIdx + 1,
        rightPage: ((nextIdx + 1) % showcasePhotos.length) + 1,
      });
      setFlipDirection(direction);

      setTimeout(() => {
        setBookIndex(nextIdx);
        setFlipDirection(null);
        setFlipTargetSpread(null);
        flipLockRef.current = false;
      }, 680);
    },
    [safeBookIndex, showcasePhotos]
  );

  useEffect(() => {
    if (!isAutoFlip || !isFlipbookInView || showcasePhotos.length <= 1) return;
    const timer = setInterval(() => {
      triggerBookTurn('next');
    }, 4800);
    return () => clearInterval(timer);
  }, [isAutoFlip, isFlipbookInView, showcasePhotos.length, triggerBookTurn]);

  const collagePrimary = showcasePhotos[collageSlotOffsets[0] % showcasePhotos.length];
  const collageTop = showcasePhotos[collageSlotOffsets[1] % showcasePhotos.length];
  const collageBottom = showcasePhotos[collageSlotOffsets[2] % showcasePhotos.length];
  const collageFourth = showcasePhotos[collageSlotOffsets[3] % showcasePhotos.length];

  const enhancerPhoto = useMemo(() => {
    if (curationConfig.presetPhotoId) {
      const pool = allValidLivePhotos.length > 0 ? allValidLivePhotos : FALLBACK_SHOWCASE_PHOTOS;
      const found = pool.find((p) => p.id === curationConfig.presetPhotoId);
      if (found) return found;
    }
    return showcasePhotos[2 % showcasePhotos.length];
  }, [curationConfig.presetPhotoId, allValidLivePhotos, showcasePhotos]);

  const toggleSelectCuratedPhoto = (id: string) => {
    setCurationConfig((prev) => {
      const exists = prev.selectedPhotoIds.includes(id);
      const nextIds = exists
        ? prev.selectedPhotoIds.filter((item) => item !== id)
        : [...prev.selectedPhotoIds, id];
      return {
        ...prev,
        mode: nextIds.length > 0 ? 'manual' : 'auto',
        selectedPhotoIds: nextIds,
      };
    });
  };

  const moveCuratedPhoto = (index: number, direction: -1 | 1) => {
    setCurationConfig((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.selectedPhotoIds.length) return prev;
      const nextIds = [...prev.selectedPhotoIds];
      const temp = nextIds[index];
      nextIds[index] = nextIds[targetIndex];
      nextIds[targetIndex] = temp;
      return {
        ...prev,
        selectedPhotoIds: nextIds,
      };
    });
  };

  const handleSaveCuration = async () => {
    if (isSavingConfig) return;
    setIsSavingConfig(true);
    setAdminSaveFeedback(null);
    try {
      window.localStorage.setItem(LANDING_CURATION_STORAGE_KEY, JSON.stringify(curationConfig));
      if (onSaveLandingConfig) {
        await onSaveLandingConfig(curationConfig);
      }
      setAdminSaveFeedback('Pengaturan kurasi foto landing page berhasil disimpan!');
      setTimeout(() => {
        setAdminSaveFeedback(null);
        setIsAdminDrawerOpen(false);
      }, 1100);
    } catch {
      setAdminSaveFeedback('Gagal menyimpan ke server, perubahan disimpan sementara di browser.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleResetCuration = () => {
    const defaultCfg: LandingPageCurationConfig = {
      mode: 'auto',
      selectedPhotoIds: [],
      presetPhotoId: undefined,
      flipbookAutoPlay: true,
    };
    setCurationConfig(defaultCfg);
    try {
      window.localStorage.removeItem(LANDING_CURATION_STORAGE_KEY);
    } catch {
      // Abaikan
    }
    setAdminSaveFeedback('Dikembalikan ke mode otomatis (6 foto terbaru).');
    setTimeout(() => setAdminSaveFeedback(null), 2500);
  };

  const markPhotoBroken = useCallback(
    (id: string) => {
      if (!isUsingLivePhotos) return;
      setBrokenIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    },
    [isUsingLivePhotos]
  );

  const handleCycleCollageSlot = (slotIdx: 0 | 1 | 2 | 3) => {
    setCollageSlotOffsets((prev) => {
      const next: [number, number, number, number] = [...prev];
      next[slotIdx] = (next[slotIdx] + 1) % showcasePhotos.length;
      return next;
    });
  };

  const handlePrevSpread = useCallback(() => {
    setIsAutoFlip(false);
    setHasFlippedOnce(true);
    triggerBookTurn('prev');
  }, [triggerBookTurn]);

  const handleNextSpread = useCallback(() => {
    setIsAutoFlip(false);
    setHasFlippedOnce(true);
    triggerBookTurn('next');
  }, [triggerBookTurn]);

  // Dukungan navigasi keyboard (ArrowLeft / ArrowRight) hanya aktif ketika Flipbook berada di dalam viewport
  useEffect(() => {
    if (!isFlipbookInView) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        handlePrevSpread();
      } else if (e.key === 'ArrowRight') {
        handleNextSpread();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFlipbookInView, handlePrevSpread, handleNextSpread]);

  const handlePreviewMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = previewCardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setTilt({
      rotateX: (0.5 - y) * 4.5,
      rotateY: (x - 0.5) * 5.5,
      glowX: x * 100,
      glowY: y * 100,
    });
  };

  const handlePreviewMouseLeave = () => {
    setTilt({ rotateX: 0, rotateY: 0, glowX: 50, glowY: 50 });
  };

  // Update posisi garis pemisah perbandingan (mendukung mouse & touch dengan pointer capture)
  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = splitContainerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(4, Math.min(96, pct)));
  }, []);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingSplitRef.current = true;
    setIsDraggingSplit(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplitRef.current) return;
    updateSplitFromClientX(e.clientX);
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplitRef.current) return;
    isDraggingSplitRef.current = false;
    setIsDraggingSplit(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const canOpenPhotos = Boolean(isSignedIn || canExploreDemo);
  const displayedTotalPhotos = isUsingLivePhotos ? Math.max(totalPhotos, liveShowcasePhotos.length) : 0;

  const currentLeftPageNum = safeBookIndex + 1;
  const currentRightPageNum = ((safeBookIndex + 1) % showcasePhotos.length) + 1;

  const baseLeftPhoto =
    flipDirection === 'prev' && flipTargetSpread ? flipTargetSpread.left : leftPhoto;
  const baseLeftPageNum =
    flipDirection === 'prev' && flipTargetSpread ? flipTargetSpread.leftPage : currentLeftPageNum;

  const baseRightPhoto =
    flipDirection === 'next' && flipTargetSpread ? flipTargetSpread.right : rightPhoto;
  const baseRightPageNum =
    flipDirection === 'next' && flipTargetSpread ? flipTargetSpread.rightPage : currentRightPageNum;

  const presetFilterClass =
    activePreset === 'warm'
      ? 'sepia-[0.22] saturate-[1.28] contrast-[1.06] brightness-[1.04]'
      : activePreset === 'cinema'
      ? 'contrast-[1.18] saturate-[1.15] hue-rotate-[-8deg] brightness-[0.97]'
      : 'grayscale contrast-[1.24] brightness-[1.03]';

  const pageTurnRatio = (100 - splitPercent) / 100;

  return (
    <div className="min-h-[100dvh] bg-[#F7F3EC] dark:bg-[#12100E] text-[#231E19] dark:text-[#F2ECE1] selection:bg-[#B47B38]/25 overflow-x-clip font-sans">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');

        .font-editorial {
          font-family: 'Cormorant Garamond', Georgia, serif;
        }
        .font-sans-ui {
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        }
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .no-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        @keyframes floatSlow {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          50% { transform: translate3d(16px, -18px, 0) scale(1.05); }
        }
        @keyframes floatReverse {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          50% { transform: translate3d(-18px, 16px, 0) scale(0.96); }
        }
        @keyframes marqueeScroll {
          0% { transform: translate3d(0, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes equalizerBar {
          0%, 100% { height: 30%; }
          50% { height: 100%; }
        }
        @keyframes tabFadeIn {
          from { opacity: 0; transform: translateY(6px) scale(0.99); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-float-slow { animation: floatSlow 12s ease-in-out infinite; }
        .animate-float-reverse { animation: floatReverse 14s ease-in-out infinite; }
        .animate-marquee {
          display: flex;
          width: max-content;
          animation: marqueeScroll 36s linear infinite;
        }
        .animate-marquee:hover {
          animation-play-state: paused;
        }
        .animate-tab-enter {
          animation: tabFadeIn 0.32s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes smoothBookFlipNext {
          0% {
            transform: rotateY(0deg);
            filter: brightness(1);
            box-shadow: -2px 0 12px rgba(18, 15, 12, 0.22);
          }
          48% {
            transform: rotateY(-90deg);
            filter: brightness(0.86);
            box-shadow: -26px 0 46px rgba(18, 15, 12, 0.5);
          }
          100% {
            transform: rotateY(-180deg);
            filter: brightness(1);
            box-shadow: 2px 0 12px rgba(18, 15, 12, 0.22);
          }
        }
        @keyframes smoothBookFlipPrev {
          0% {
            transform: rotateY(0deg);
            filter: brightness(1);
            box-shadow: 2px 0 12px rgba(18, 15, 12, 0.22);
          }
          48% {
            transform: rotateY(90deg);
            filter: brightness(0.86);
            box-shadow: 26px 0 46px rgba(18, 15, 12, 0.5);
          }
          100% {
            transform: rotateY(180deg);
            filter: brightness(1);
            box-shadow: -2px 0 12px rgba(18, 15, 12, 0.22);
          }
        }
        .smooth-flip-leaf-next {
          transform-origin: left center;
          transform-style: preserve-3d;
          will-change: transform;
          animation: smoothBookFlipNext 0.68s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .smooth-flip-leaf-prev {
          transform-origin: right center;
          transform-style: preserve-3d;
          will-change: transform;
          animation: smoothBookFlipPrev 0.68s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .animate-float-slow,
          .animate-float-reverse,
          .animate-marquee,
          .animate-tab-enter {
            animation: none !important;
          }
        }
      `}</style>

      {/* Editorial Top Bar — Serasi dengan warna kertas & espresso */}
      <header
        className={`sticky top-0 z-40 transition-all duration-300 font-sans-ui ${
          scrolled
            ? 'border-b border-[#E5DDD0] dark:border-[#2A241E] bg-[#F7F3EC]/90 dark:bg-[#12100E]/90 backdrop-blur-xl'
            : 'border-b border-transparent bg-transparent'
        }`}
      >
        <div className="flex h-16 sm:h-18 w-full items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
          <a
            href="#beranda"
            className="group flex items-center gap-3 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B47B38] rounded-xl"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#241E19] dark:bg-[#D49B4B] text-[#E5B66E] dark:text-[#171310] shadow-sm transition-transform duration-300 group-hover:scale-105">
              <Camera className="w-4 h-4" />
            </span>
            <div className="flex flex-col">
              <span className="font-editorial text-xl sm:text-2xl font-bold tracking-tight leading-none text-[#231E19] dark:text-[#F5EFE6]">
                GALERI KAMERA
              </span>
              <span className="hidden sm:inline text-[10px] uppercase tracking-[0.2em] text-[#7A6F64] dark:text-[#9E9284] mt-0.5">
                Fine-Art Photo Archive
              </span>
            </div>
          </a>

          {/* Navigasi Desktop */}
          <nav
            aria-label="Navigasi Utama"
            className="hidden md:flex items-center gap-1 rounded-full border border-[#E2D9CB] dark:border-[#2B251F] bg-[#EFE9DF]/80 dark:bg-[#1B1714]/80 px-2 py-1 text-xs font-medium text-[#5E544A] dark:text-[#C5B9AA] backdrop-blur-md"
          >
            {NAV_LINKS.map((nav) => (
              <a
                key={nav.href}
                href={nav.href}
                className="rounded-full px-3.5 py-1.5 hover:bg-[#FAF6F0] dark:hover:bg-[#27211C] hover:text-[#231E19] dark:hover:text-[#F5EFE6] transition-colors"
              >
                {nav.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setIsAdminDrawerOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#B47B38]/40 bg-[#B47B38]/12 hover:bg-[#B47B38]/20 px-3.5 text-xs font-semibold text-[#8C5B22] dark:text-[#E2B26B] transition-colors"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Atur Foto Landing</span>
                <span className="sm:hidden">Kurasi</span>
              </button>
            )}

            <PWAInstallButton variant="pill" />

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#DED6CA] dark:border-[#2E2924] bg-[#FAF6F0]/90 dark:bg-[#1A1714]/90 text-[#4A4139] dark:text-[#D5C9BA] hover:border-[#B47B38] transition-all"
            >
              {isDark ? <Sun className="w-4 h-4 text-[#E2B26B]" /> : <Moon className="w-4 h-4 text-[#4A4139]" />}
            </button>

            {isSignedIn ? (
              <button
                type="button"
                onClick={onEnterGallery}
                className="group inline-flex h-9 items-center gap-1.5 rounded-full bg-[#241E19] dark:bg-[#D49B4B] hover:bg-[#9C672A] dark:hover:bg-[#E2AD60] px-4 text-xs font-semibold text-[#FAF6F0] dark:text-[#171310] transition-all"
              >
                <span>Buka Galeri</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex h-9 items-center rounded-full border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0]/90 dark:bg-[#1A1714]/90 px-3.5 text-xs font-semibold text-[#2B241E] dark:text-[#EAE3D8] hover:border-[#241E19] dark:hover:border-[#B47B38] transition-colors"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="group hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full bg-[#241E19] dark:bg-[#D49B4B] hover:bg-[#3A3028] dark:hover:bg-[#E2AD60] px-4 text-xs font-semibold text-[#FAF6F0] dark:text-[#171310] shadow-sm transition-all"
                >
                  <span>Mulai Gratis</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Navigasi Cepat Khusus Layar Mobile (< md) */}
        <nav
          aria-label="Navigasi Cepat Mobile"
          className="md:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[#E5DDD0]/80 dark:border-[#2A241E]/80 bg-[#F7F3EC]/95 dark:bg-[#12100E]/95 px-4 py-2 text-[11px] font-medium text-[#5E544A] dark:text-[#C5B9AA] backdrop-blur-md"
        >
          {NAV_LINKS.map((nav) => (
            <a
              key={nav.href}
              href={nav.href}
              className="shrink-0 rounded-full border border-[#E2D9CB] dark:border-[#2B251F] bg-[#FAF6F0] dark:bg-[#1A1714] px-3 py-1 hover:border-[#B47B38] hover:text-[#231E19] dark:hover:text-[#F5EFE6] transition-colors"
            >
              {nav.label}
            </a>
          ))}
        </nav>
      </header>

      <main id="beranda" className="font-sans-ui">
        {/* HERO SECTION: Editorial Monograph + Full-Bleed Dual-Page Album Flipbook */}
        <section className="relative overflow-hidden pt-8 pb-16 sm:pt-12 sm:pb-24 lg:pt-16 lg:pb-28">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="animate-float-slow absolute -top-28 right-[-4%] h-[420px] w-[420px] rounded-full bg-[#D49B4B]/14 dark:bg-[#D49B4B]/10 blur-3xl" />
            <div className="animate-float-reverse absolute top-1/3 -left-24 h-[360px] w-[360px] rounded-full bg-[#C7B7A3]/20 dark:bg-[#6E563B]/12 blur-3xl" />
          </div>

          <div className="relative w-full px-4 sm:px-6 lg:px-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Column: Fine-Art Editorial Copy */}
              <div className="lg:col-span-5 space-y-6">
                <Reveal delay={0} yOffset={16}>
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#DED5C7] dark:border-[#2E2822] bg-[#FAF6F0]/90 dark:bg-[#1A1714]/90 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-[#5E5348] dark:text-[#E2B26B] backdrop-blur-md">
                    <Sparkles className="w-3.5 h-3.5 text-[#A36D2E] dark:text-[#D49B4B]" />
                    <span>Edisi Digital · Album &amp; Kolase</span>
                  </div>
                </Reveal>

                <Reveal delay={80} yOffset={20}>
                  <h1 className="font-editorial text-4xl sm:text-5xl lg:text-[3.65rem] font-semibold tracking-tight leading-[1.04] text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                    Setiap bingkai layak menjadi{' '}
                    <span className="italic font-normal text-[#9C672A] dark:text-[#DDA85B]">
                      kisah yang abadi.
                    </span>
                  </h1>
                </Reveal>

                <Reveal delay={160} yOffset={20}>
                  <p className="text-sm sm:text-base leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                    Bukan sekadar penyimpanan awan biasa. <strong className="font-semibold text-[#231E19] dark:text-[#F5EFE6]">GALERI KAMERA</strong> merangkai foto-foto Anda menjadi buku album digital full-bleed, kolase editorial 50 template, dan arsip privat yang tersinkron langsung ke Google Drive Anda.
                  </p>
                </Reveal>

                <Reveal delay={240} yOffset={20}>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {isSignedIn ? (
                      <button
                        type="button"
                        onClick={onEnterGallery}
                        className="group inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-[#241E19] dark:bg-[#D49B4B] hover:bg-[#382F27] dark:hover:bg-[#E2AD60] px-7 text-sm font-semibold text-[#FAF6F0] dark:text-[#171310] shadow-lg shadow-[#241E19]/15 transition-all hover:-translate-y-0.5"
                      >
                        <span>Masuk ke Ruang Galeri</span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenAuth('register')}
                          className="group inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-[#241E19] dark:bg-[#D49B4B] hover:bg-[#382F27] dark:hover:bg-[#E2AD60] px-7 text-sm font-semibold text-[#FAF6F0] dark:text-[#171310] shadow-lg shadow-[#241E19]/15 transition-all hover:-translate-y-0.5"
                        >
                          <span>Buat Album Gratis</span>
                          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                        </button>

                        {canExploreDemo ? (
                          <button
                            type="button"
                            onClick={onEnterGallery}
                            className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0]/90 dark:bg-[#1A1714]/90 hover:border-[#241E19] dark:hover:border-[#B47B38] px-6 text-sm font-semibold text-[#2B241E] dark:text-[#EAE3D8] backdrop-blur-sm transition-all hover:-translate-y-0.5"
                          >
                            <Eye className="w-4 h-4 text-[#9C672A] dark:text-[#D49B4B]" />
                            <span>Lihat Demo</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenAuth('login')}
                            className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0]/90 dark:bg-[#1A1714]/90 px-6 text-sm font-semibold text-[#2B241E] dark:text-[#EAE3D8] transition-colors"
                          >
                            <span>Masuk Akun</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </Reveal>

                {/* Minimalist Editorial Metrics */}
                <Reveal delay={320} yOffset={16}>
                  <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[#E2D9CB] dark:border-[#2A241E]">
                    <div>
                      <p className="font-editorial text-2xl sm:text-3xl font-bold text-[#231E19] dark:text-[#F5EFE6]">
                        {isUsingLivePhotos ? displayedTotalPhotos : '50+'}
                      </p>
                      <p className="text-[11px] text-[#7A6F64] dark:text-[#9E9284]">
                        {isUsingLivePhotos ? 'Karya Tersimpan' : 'Tata Letak Kolase'}
                      </p>
                    </div>
                    <div>
                      <p className="font-editorial text-2xl sm:text-3xl font-bold text-[#231E19] dark:text-[#F5EFE6]">
                        {isUsingLivePhotos && totalAlbums > 0 ? totalAlbums : '3D'}
                      </p>
                      <p className="text-[11px] text-[#7A6F64] dark:text-[#9E9284]">
                        {isUsingLivePhotos && totalAlbums > 0 ? 'Bab Album' : 'Flipbook Full-Bleed'}
                      </p>
                    </div>
                    <div>
                      <p className="font-editorial text-2xl sm:text-3xl font-bold text-[#231E19] dark:text-[#F5EFE6]">
                        100%
                      </p>
                      <p className="text-[11px] text-[#7A6F64] dark:text-[#9E9284]">Milik Anda di Drive</p>
                    </div>
                  </div>
                </Reveal>
              </div>

              {/* Right Column: Interactive Dual-Page Full-Bleed Album Showcase */}
              <div className="lg:col-span-7 [perspective:1800px]">
                <Reveal delay={140} yOffset={26}>
                  <div
                    ref={previewCardRef}
                    onMouseMove={handlePreviewMouseMove}
                    onMouseLeave={handlePreviewMouseLeave}
                    style={{
                      transform: `rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg)`,
                    }}
                    className="relative transition-transform duration-300 ease-out will-change-transform"
                  >
                    <div className="animate-tab-enter space-y-3">
                      <div className="relative rounded-2xl bg-[#1C1814] p-2 sm:p-2.5 overflow-hidden shadow-2xl shadow-[#241E19]/25 dark:shadow-black/80 border border-[#322B24]">
                        <div className="relative grid grid-cols-2 bg-[#14110E] gap-1.5 sm:gap-2 rounded-xl overflow-hidden [perspective:2200px]">
                          {/* Halaman Kiri Dasar */}
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label="Halaman kiri album, klik untuk membalik ke halaman sebelumnya"
                            onClick={handlePrevSpread}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handlePrevSpread();
                              }
                            }}
                            title="Klik untuk halaman sebelumnya"
                            className="overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D49B4B]"
                          >
                            <AlbumPhotoSheet
                              photo={baseLeftPhoto}
                              pageNumber={baseLeftPageNum}
                              side="left"
                              showSkeleton={showInitialSkeleton}
                              onImageError={markPhotoBroken}
                            />
                          </div>

                          {/* Halaman Kanan Dasar */}
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label="Halaman kanan album, klik untuk membalik ke halaman berikutnya"
                            onClick={handleNextSpread}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleNextSpread();
                              }
                            }}
                            title="Klik untuk halaman berikutnya"
                            className="overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D49B4B]"
                          >
                            <AlbumPhotoSheet
                              photo={baseRightPhoto}
                              pageNumber={baseRightPageNum}
                              side="right"
                              showSkeleton={showInitialSkeleton}
                              onImageError={markPhotoBroken}
                            />
                          </div>

                          {/* Lembar Animasi Dua Sisi: Kanan -> Kiri (Next) */}
                          {flipDirection === 'next' && flipTargetSpread && (
                            <div
                              aria-hidden="true"
                              className="smooth-flip-leaf-next pointer-events-none absolute inset-y-0 right-0 w-[calc(50%-0.1875rem)] sm:w-[calc(50%-0.25rem)] z-20"
                            >
                              {/* Sisi Depan Lembar: Halaman kanan lama yang sedang diangkat */}
                              <div className="absolute inset-0 [backface-visibility:hidden] overflow-hidden">
                                <AlbumPhotoSheet
                                  photo={rightPhoto}
                                  pageNumber={currentRightPageNum}
                                  side="right"
                                  showSkeleton={showInitialSkeleton}
                                  onImageError={markPhotoBroken}
                                />
                              </div>

                              {/* Sisi Belakang Lembar: Halaman kiri baru yang akan mendarat di posisi kiri */}
                              <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] overflow-hidden">
                                <AlbumPhotoSheet
                                  photo={flipTargetSpread.left}
                                  pageNumber={flipTargetSpread.leftPage}
                                  side="left"
                                  showSkeleton={showInitialSkeleton}
                                  onImageError={markPhotoBroken}
                                />
                              </div>
                            </div>
                          )}

                          {/* Lembar Animasi Dua Sisi: Kiri -> Kanan (Prev) */}
                          {flipDirection === 'prev' && flipTargetSpread && (
                            <div
                              aria-hidden="true"
                              className="smooth-flip-leaf-prev pointer-events-none absolute inset-y-0 left-0 w-[calc(50%-0.1875rem)] sm:w-[calc(50%-0.25rem)] z-20"
                            >
                              {/* Sisi Depan Lembar: Halaman kiri lama yang sedang diangkat */}
                              <div className="absolute inset-0 [backface-visibility:hidden] overflow-hidden">
                                <AlbumPhotoSheet
                                  photo={leftPhoto}
                                  pageNumber={currentLeftPageNum}
                                  side="left"
                                  showSkeleton={showInitialSkeleton}
                                  onImageError={markPhotoBroken}
                                />
                              </div>

                              {/* Sisi Belakang Lembar: Halaman kanan baru yang akan mendarat di posisi kanan */}
                              <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] overflow-hidden">
                                <AlbumPhotoSheet
                                  photo={flipTargetSpread.right}
                                  pageNumber={flipTargetSpread.rightPage}
                                  side="right"
                                  showSkeleton={showInitialSkeleton}
                                  onImageError={markPhotoBroken}
                                />
                              </div>
                            </div>
                          )}

                          {/* Garis punggung tengah buku */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-1 bg-gradient-to-r from-[#0F0C09]/70 via-[#E8DEC8]/25 to-[#0F0C09]/70 z-10"
                          />

                          {/* Micro-hint interaksi flip halaman */}
                          {!hasFlippedOnce && !showInitialSkeleton && (
                            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 rounded-full bg-[#181410]/85 px-3 py-1 text-[10px] font-medium text-[#F0D5A8] border border-[#E8DEC8]/15 backdrop-blur-md shadow-lg">
                              <BookOpen className="w-3 h-3 text-[#D49B4B]" />
                              <span>Klik halaman atau tekan panah ← / → untuk membalik</span>
                            </div>
                          )}
                        </div>

                        {/* Bottom Album Controls */}
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-[#D5C9BA] text-[11px] px-1">
                          <div className="inline-flex items-center gap-2 rounded-full bg-[#FAF6F0]/8 px-3 py-1">
                            <Music2 className="w-3.5 h-3.5 text-[#D49B4B]" />
                            <span className="truncate max-w-[130px] sm:max-w-[190px] text-[#EFE8DC] font-medium">
                              {leftPhoto.album} — {leftPhoto.title}
                            </span>
                            <span className="inline-flex items-end gap-0.5 h-2.5 w-3" aria-hidden="true">
                              <span
                                style={{ animation: isAutoFlip || isAudioPlaying ? 'equalizerBar 0.8s ease-in-out infinite' : 'none' }}
                                className="w-0.5 h-1.5 bg-[#D49B4B] rounded-full"
                              />
                              <span
                                style={{ animation: isAutoFlip || isAudioPlaying ? 'equalizerBar 0.6s ease-in-out infinite 0.2s' : 'none' }}
                                className="w-0.5 h-2.5 bg-[#EFE8DC] rounded-full"
                              />
                              <span
                                style={{ animation: isAutoFlip || isAudioPlaying ? 'equalizerBar 0.9s ease-in-out infinite 0.4s' : 'none' }}
                                className="w-0.5 h-1 bg-[#D49B4B] rounded-full"
                              />
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={toggleAmbientMusic}
                              aria-label={isAudioPlaying ? 'Matikan musik ambient' : 'Putar musik piano ambient'}
                              title={isAudioPlaying ? 'Matikan musik ambient' : 'Putar musik piano ambient'}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                                isAudioPlaying
                                  ? 'bg-[#D49B4B]/25 text-[#E8C184]'
                                  : 'bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/20 text-[#FAF6F0]'
                              }`}
                            >
                              {isAudioPlaying ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsAutoFlip((v) => !v)}
                              aria-label={isAutoFlip ? 'Jeda putar otomatis' : 'Putar otomatis'}
                              title={isAutoFlip ? 'Jeda putar otomatis' : 'Putar otomatis'}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/20 text-[#FAF6F0] transition-colors"
                            >
                              {isAutoFlip ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={handlePrevSpread}
                              aria-label="Halaman sebelumnya"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/20 text-[#FAF6F0] transition-colors active:scale-90"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="px-1.5 font-mono text-[11px] text-[#D5C9BA]">
                              {currentLeftPageNum}–{currentRightPageNum}
                            </span>
                            <button
                              type="button"
                              onClick={handleNextSpread}
                              aria-label="Halaman berikutnya"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/20 text-[#FAF6F0] transition-colors active:scale-90"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>
            </div>
          </div>
        </section>

        {/* Subtle Editorial Ticker */}
        <div className="border-y border-[#E2D9CB] dark:border-[#2A241E] bg-[#EFE9DF]/75 dark:bg-[#181512]/80 py-3.5 overflow-hidden backdrop-blur-sm">
          <div className="animate-marquee flex items-center gap-10 text-xs font-medium tracking-wider uppercase text-[#7A6F64] dark:text-[#9E9284]">
            {[
              'Buku Album Full-Bleed 3D',
              'Studio Kolase 50 Template',
              'Cadangan Google Drive 2-Arah',
              'Album Privat Ber-PIN',
              'Berbagi Instan via QR Code',
              'Metadata EXIF Kamera Native',
              'Musik Ambient Web Audio',
              'PWA Offline Ready',
              'Buku Album Full-Bleed 3D',
              'Studio Kolase 50 Template',
              'Cadangan Google Drive 2-Arah',
              'Album Privat Ber-PIN',
            ].map((item, idx) => (
              <span key={`${item}-${idx}`} className="inline-flex items-center gap-3 shrink-0">
                <span className="h-1 w-1 rounded-full bg-[#9C672A] dark:bg-[#D49B4B]" />
                <span>{item}</span>
              </span>
            ))}
          </div>
        </div>

        {/* 1. EXHIBITION GALLERY WALL (Dinding Pameran - 6 Foto Unik Terbaru / Kurasi Admin) */}
        <section
          id="pameran"
          className="border-b border-[#E2D9CB] dark:border-[#2A241E] w-full px-4 sm:px-6 lg:px-10 py-20 sm:py-28"
        >
          <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
            <div className="space-y-2 max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                {curationConfig.mode === 'manual' && curationConfig.selectedPhotoIds.length > 0
                  ? 'Kurasi Pilihan Admin'
                  : isUsingLivePhotos
                  ? 'Kurasi Galeri Anda'
                  : 'Dinding Pameran'}
              </p>
              <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6]">
                {isUsingLivePhotos ? 'Karya terbaru di ruang Anda.' : 'Tampil bersih layaknya pameran.'}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsAdminDrawerOpen(true)}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#B47B38]/45 bg-[#B47B38]/12 hover:bg-[#B47B38]/20 px-4 text-xs font-semibold text-[#8C5B22] dark:text-[#E2B26B] transition-all"
                >
                  <Settings2 className="w-4 h-4" />
                  <span>Pilih Foto Tampil</span>
                </button>
              )}

              {canOpenPhotos && (
                <button
                  type="button"
                  onClick={onEnterGallery}
                  className="group inline-flex h-11 items-center gap-2 rounded-full border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0] dark:bg-[#1A1714] px-5 text-xs font-semibold text-[#231E19] dark:text-[#F5EFE6] hover:border-[#241E19] dark:hover:border-[#D49B4B] transition-all"
                >
                  <span>
                    {isUsingLivePhotos ? `Jelajahi Semua (${displayedTotalPhotos})` : 'Masuk ke Galeri Contoh'}
                  </span>
                  <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>
              )}
            </div>
          </Reveal>

          {showInitialSkeleton ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[4/5] rounded-2xl bg-[#E8E0D4] dark:bg-[#231E1A] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {gridPhotos.map((item, idx) => {
                const isInteractive = Boolean(item.sourcePhoto && onSelectPhoto && canOpenPhotos);
                return (
                  <Reveal key={item.id} delay={(idx % 3) * 90}>
                    <figure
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
                      className={`group flex flex-col gap-3 ${
                        isInteractive ? 'cursor-pointer focus-visible:outline-none' : ''
                      }`}
                    >
                      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl bg-[#E8E0D4] dark:bg-[#231E1A] shadow-sm group-hover:shadow-xl group-hover:shadow-[#241E19]/12 transition-all duration-500">
                        <img
                          src={item.url}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          onError={() => markPhotoBroken(item.id)}
                          className="h-full w-full object-cover object-center will-change-transform transition-transform duration-700 ease-out group-hover:scale-105"
                        />
                        {item.isSyncedDrive && isUsingLivePhotos && (
                          <span
                            title="Tersinkron ke Google Drive"
                            className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-[#181410]/70 px-2.5 py-0.5 text-[10px] font-medium text-[#E5C287] backdrop-blur-md"
                          >
                            <Cloud className="w-3 h-3" />
                            <span>Drive</span>
                          </span>
                        )}
                      </div>

                      <figcaption className="flex items-start justify-between gap-3 px-0.5">
                        <div className="min-w-0">
                          <h3 className="font-editorial text-xl font-semibold text-[#231E19] dark:text-[#F5EFE6] truncate group-hover:text-[#9C672A] dark:group-hover:text-[#DDA85B] transition-colors">
                            {item.title}
                          </h3>
                          <p className="text-xs text-[#7A6F64] dark:text-[#9E9284] truncate">
                            {item.album} · {item.exif}
                          </p>
                        </div>
                        {item.isFavorite && (
                          <Heart className="w-4 h-4 text-[#B4624B] fill-[#B4624B] shrink-0 mt-1" />
                        )}
                      </figcaption>
                    </figure>
                  </Reveal>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. INTERACTIVE LIVE PHOTO EDITOR DEMO SECTION (Before/After Komposisi Asli) */}
        <section
          id="editor-preview"
          className="border-b border-[#E2D9CB] dark:border-[#2A241E] bg-[#EFE9DF]/65 dark:bg-[#171411]/70 py-20 sm:py-28"
        >
          <div className="w-full px-4 sm:px-6 lg:px-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <Reveal className="lg:col-span-5 space-y-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                  Coba Langsung Di Sini
                </p>
                <h2 className="font-editorial text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                  Sempurnakan nuansa warna langsung di peramban.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                  Geser garis pemisah ke kiri atau ke kanan untuk membandingkan foto asli (Before) dengan hasil olah warna preset editorial (After) secara presisi.
                </p>

                {/* Preset Switcher Pills */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    { id: 'warm' as const, label: 'Golden Hour' },
                    { id: 'cinema' as const, label: 'Editorial Film' },
                    { id: 'bw' as const, label: 'Monokrom Klasik' },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setActivePreset(preset.id)}
                      className={`rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                        activePreset === preset.id
                          ? 'bg-[#241E19] dark:bg-[#D49B4B] text-[#FAF6F0] dark:text-[#171310] shadow-sm'
                          : 'border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0] dark:bg-[#1A1714] text-[#4A4139] dark:text-[#C5B9AA] hover:border-[#241E19] dark:hover:border-[#B47B38]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <p className="text-xs text-[#7A6F64] dark:text-[#9E9284] pt-1">
                  * Mendukung penyesuaian eksposur, kontras, kehangatan, vignette, rotasi, dan rasio potong 1:1, 4:5, hingga 16:9.
                </p>
              </Reveal>

              {/* Interactive Before / After Comparison Frame */}
              <Reveal delay={120} className="lg:col-span-7">
                <div
                  ref={splitContainerRef}
                  onPointerDown={handleSplitPointerDown}
                  onPointerMove={handleSplitPointerMove}
                  onPointerUp={handleSplitPointerUp}
                  onPointerCancel={handleSplitPointerUp}
                  className={`relative aspect-[16/10] w-full overflow-hidden rounded-3xl border border-[#DED5C7] dark:border-[#2E2822] shadow-2xl shadow-[#241E19]/15 select-none touch-none bg-[#181410] ${
                    isDraggingSplit ? 'cursor-grabbing' : 'cursor-ew-resize'
                  }`}
                >
                  {/* Edited Image (Full Layer Kanan) */}
                  <img
                    src={enhancerPhoto.url}
                    alt="Hasil Preset Warna"
                    draggable={false}
                    className={`h-full w-full object-cover transition-all duration-300 ${presetFilterClass}`}
                  />

                  {/* Original Unedited Image (Clipped Left Layer menjaga komposisi asli) */}
                  <div
                    style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                    className="absolute inset-0 overflow-hidden"
                  >
                    <img
                      src={enhancerPhoto.url}
                      alt="Foto Asli Sebelum Preset"
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                    {/* Bayangan lipatan halus di sepanjang garis pemisah */}
                    <div
                      aria-hidden="true"
                      style={{
                        left: `${splitPercent}%`,
                        opacity: Math.max(0.25, Math.min(0.85, pageTurnRatio + 0.15)),
                      }}
                      className="pointer-events-none absolute inset-y-0 -translate-x-full w-16 bg-gradient-to-l from-[#120F0C]/50 via-[#120F0C]/15 to-transparent"
                    />
                  </div>

                  {/* Labels */}
                  <span className="pointer-events-none absolute top-4 left-4 rounded-full bg-[#181410]/70 px-3 py-1 text-[11px] font-medium text-[#FAF6F0] backdrop-blur-md">
                    Asli (Before)
                  </span>
                  <span className="pointer-events-none absolute top-4 right-4 rounded-full bg-[#D49B4B]/95 px-3 py-1 text-[11px] font-semibold text-[#171310] backdrop-blur-md">
                    Preset: {activePreset === 'warm' ? 'Golden Hour' : activePreset === 'cinema' ? 'Editorial Film' : 'Monokrom'}
                  </span>

                  {/* Vertical Divider Handle */}
                  <div
                    style={{ left: `${splitPercent}%` }}
                    className="pointer-events-none absolute inset-y-0 -translate-x-1/2 w-0.5 bg-[#FAF6F0] shadow-[0_0_16px_rgba(18,15,12,0.75)]"
                  >
                    <div
                      className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF6F0] text-[#231E19] shadow-xl ring-4 ring-[#181410]/20 transition-transform duration-150 ${
                        isDraggingSplit ? 'scale-110 ring-[#D49B4B]/55' : ''
                      }`}
                    >
                      <ChevronLeft className="w-4 h-4 -mr-0.5" />
                      <ChevronRight className="w-4 h-4 -ml-0.5" />
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* 3. INTERACTIVE STUDIO KOLASE DEMO SECTION */}
        <section
          id="kolase-showcase"
          className="border-b border-[#E2D9CB] dark:border-[#2A241E] py-20 sm:py-28"
        >
          <div className="w-full px-4 sm:px-6 lg:px-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left: Interactive Live Collage Canvas */}
              <Reveal className="lg:col-span-7 order-2 lg:order-1">
                <div>
                  {/* Paper Sheet */}
                  <div
                    className={`relative mx-auto max-w-lg rounded-2xl p-5 sm:p-7 shadow-[0_24px_60px_-15px_rgba(36,30,25,0.16)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] border transition-all duration-300 ${
                      collagePaper === 'obsidian'
                        ? 'bg-[#181411] text-[#F5EFE6] border-[#2E2822] ring-1 ring-[#FAF6F0]/10'
                        : collagePaper === 'sand'
                        ? 'bg-[#F2E9DB] text-[#231E19] border-[#B47B38]/20 ring-1 ring-[#241E19]/5'
                        : 'bg-[#FCF9F4] text-[#231E19] border-[#E2D9CB] ring-1 ring-[#241E19]/5'
                    }`}
                  >
                    {/* Header Tipografi Editorial Kanvas */}
                    <div className="text-center space-y-1 mb-5">
                      <p
                        className={`text-[9px] font-semibold uppercase tracking-[0.28em] ${
                          collagePaper === 'obsidian' ? 'text-[#D49B4B]' : 'text-[#9C672A]'
                        }`}
                      >

                      </p>
                      <h3 className="font-editorial italic text-2xl sm:text-3xl font-semibold tracking-tight truncate px-2">
                        {collageCaption.trim() || 'Cerita Akhir Pekan'}
                      </h3>
                    </div>

                    {/* Area Slot Kolase Dinamis dengan Tinggi Proporsional Konsisten */}
                    <div className="aspect-[4/4.3] w-full">
                      {collageLayout === 'arch' && (
                        <div className={`grid grid-cols-12 h-full ${collageGap === 'airy' ? 'gap-4' : 'gap-2.5'}`}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={`Slot kolase utama: ${collagePrimary.title}. Klik untuk mengganti foto.`}
                            onClick={() => handleCycleCollageSlot(0)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleCycleCollageSlot(0);
                              }
                            }}
                            className="group relative col-span-7 h-full overflow-hidden rounded-t-full rounded-b-xl bg-[#E8E0D4] dark:bg-[#231E1A] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B47B38]"
                          >
                            {showInitialSkeleton ? (
                              <div className="h-full w-full animate-pulse bg-[#DDD3C4] dark:bg-[#2C2621]" />
                            ) : (
                              <img
                                src={collagePrimary.thumbUrl}
                                alt={collagePrimary.title}
                                onError={() => markPhotoBroken(collagePrimary.id)}
                                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                              />
                            )}
                            <span className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#181410]/75 px-2.5 py-1 text-[10px] font-medium text-[#FAF6F0] backdrop-blur-md">
                                <RefreshCw className="w-2.5 h-2.5" />
                                <span>Ganti Foto</span>
                              </span>
                            </span>
                          </div>

                          <div className={`col-span-5 flex flex-col h-full ${collageGap === 'airy' ? 'gap-4' : 'gap-2.5'}`}>
                            {[
                              { photo: collageTop, slot: 1 as const },
                              { photo: collageBottom, slot: 2 as const },
                            ].map(({ photo, slot }) => (
                              <div
                                key={`${photo.id}-${slot}`}
                                role="button"
                                tabIndex={0}
                                aria-label={`Slot kolase ${slot + 1}: ${photo.title}. Klik untuk mengganti foto.`}
                                onClick={() => handleCycleCollageSlot(slot)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleCycleCollageSlot(slot);
                                  }
                                }}
                                className="group relative flex-1 overflow-hidden rounded-xl bg-[#E8E0D4] dark:bg-[#231E1A] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B47B38]"
                              >
                                {showInitialSkeleton ? (
                                  <div className="h-full w-full animate-pulse bg-[#DDD3C4] dark:bg-[#2C2621]" />
                                ) : (
                                  <img
                                    src={photo.thumbUrl}
                                    alt={photo.title}
                                    onError={() => markPhotoBroken(photo.id)}
                                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                  />
                                )}
                                <span className="pointer-events-none absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-[#181410]/75 p-1.5 text-[#FAF6F0] backdrop-blur-md">
                                  <RefreshCw className="w-2.5 h-2.5" />
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {collageLayout === 'polaroid' && (
                        <div className={`grid grid-cols-2 h-full items-center px-1 ${collageGap === 'airy' ? 'gap-5' : 'gap-3.5'}`}>
                          {[
                            { item: collagePrimary, slot: 0 as const },
                            { item: collageTop, slot: 1 as const },
                          ].map(({ item, slot }) => (
                            <div
                              key={`${item.id}-${slot}`}
                              role="button"
                              tabIndex={0}
                              aria-label={`Kartu polaroid ${item.title}. Klik untuk mengganti foto.`}
                              onClick={() => handleCycleCollageSlot(slot)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleCycleCollageSlot(slot);
                                }
                              }}
                              style={{ transform: slot === 0 ? 'rotate(-2.2deg) translateY(-6px)' : 'rotate(2.2deg) translateY(8px)' }}
                              className={`group cursor-pointer rounded-xl p-2.5 pb-5 shadow-lg transition-all duration-300 hover:rotate-0 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B47B38] ${
                                collagePaper === 'obsidian'
                                  ? 'bg-[#211C17] border border-[#322B24]'
                                  : 'bg-[#FAF6F0] border border-[#E2D9CB]'
                              }`}
                            >
                              <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-[#E8E0D4] dark:bg-[#231E1A]">
                                <img
                                  src={item.thumbUrl}
                                  alt={item.title}
                                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                />
                                <span className="pointer-events-none absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-[#181410]/75 p-1.5 text-[#FAF6F0] backdrop-blur-md">
                                  <RefreshCw className="w-2.5 h-2.5" />
                                </span>
                              </div>
                              <p
                                className={`mt-2.5 font-editorial italic text-sm truncate text-center ${
                                  collagePaper === 'obsidian' ? 'text-[#D5C9BA]' : 'text-[#4A4139]'
                                }`}
                              >
                                {item.title}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {collageLayout === 'filmstrip' && (
                        <div className="h-full rounded-xl bg-[#181410] p-2.5 flex flex-col justify-between border border-[#2E2822]">
                          <div className={`flex flex-col h-full ${collageGap === 'airy' ? 'gap-3' : 'gap-2'}`}>
                            {[
                              { item: collagePrimary, slot: 0 as const },
                              { item: collageTop, slot: 1 as const },
                              { item: collageBottom, slot: 2 as const },
                            ].map(({ item, slot }) => (
                              <div
                                key={`${item.id}-film-${slot}`}
                                role="button"
                                tabIndex={0}
                                aria-label={`Frame filmstrip ${item.title}. Klik untuk mengganti foto.`}
                                onClick={() => handleCycleCollageSlot(slot)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleCycleCollageSlot(slot);
                                  }
                                }}
                                className="group relative flex-1 overflow-hidden rounded-lg bg-[#211C17] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D49B4B]"
                              >
                                <img
                                  src={item.url}
                                  alt={item.title}
                                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                />
                                <span className="absolute bottom-1.5 right-2 rounded bg-[#120F0C]/75 px-2 py-0.5 font-mono text-[9px] text-[#E5B66E]">
                                  0{slot + 1}A · {item.title}
                                </span>
                                <span className="pointer-events-none absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-[#120F0C]/75 p-1 text-[#FAF6F0]">
                                  <RefreshCw className="w-2.5 h-2.5" />
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {collageLayout === 'grid4' && (
                        <div className={`grid grid-cols-2 grid-rows-2 h-full ${collageGap === 'airy' ? 'gap-4' : 'gap-2.5'}`}>
                          {[
                            { item: collagePrimary, slot: 0 as const },
                            { item: collageTop, slot: 1 as const },
                            { item: collageBottom, slot: 2 as const },
                            { item: collageFourth, slot: 3 as const },
                          ].map(({ item, slot }) => (
                            <div
                              key={`${item.id}-grid-${slot}`}
                              role="button"
                              tabIndex={0}
                              aria-label={`Slot grid ${item.title}. Klik untuk mengganti foto.`}
                              onClick={() => handleCycleCollageSlot(slot)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleCycleCollageSlot(slot);
                                }
                              }}
                              className="group relative h-full w-full overflow-hidden rounded-xl bg-[#E8E0D4] dark:bg-[#231E1A] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B47B38]"
                            >
                              <img
                                src={item.thumbUrl}
                                alt={item.title}
                                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                              />
                              <span className="pointer-events-none absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-[#181410]/75 p-1.5 text-[#FAF6F0] backdrop-blur-md">
                                <RefreshCw className="w-2.5 h-2.5" />
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Footer Kanvas */}
                    <div
                      className={`mt-5 pt-3 border-t flex items-center justify-between gap-2 text-[11px] ${
                        collagePaper === 'obsidian'
                          ? 'border-[#2E2822] text-[#9E9284]'
                          : 'border-[#E2D9CB] text-[#7A6F64]'
                      }`}
                    >
                      <span className="font-mono text-[10px] uppercase tracking-wider">
                        {collageLayout === 'arch'
                          ? 'Editorial Arch'
                          : collageLayout === 'polaroid'
                          ? 'Polaroid Duo'
                          : collageLayout === 'filmstrip'
                          ? '35mm Filmstrip'
                          : 'Grid 4-Slot'}
                      </span>
                    </div>
                  </div>
                </div>
              </Reveal>

              {/* Right: Interactive Collage Controls */}
              <Reveal delay={120} className="lg:col-span-5 order-1 lg:order-2 space-y-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                  Demo Interaktif Studio Kolase
                </p>
                <h2 className="font-editorial text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                  Rangkai beberapa momen menjadi satu kanvas artistik.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                  Uji langsung tata letak kolase di samping: ganti template bingkai, ubah warna kertas kanvas, tulis judul cerita Anda, atau klik bingkai foto untuk menggantinya.
                </p>

                {/* Kontrol 1: Pilihan Tata Letak */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#7A6F64] dark:text-[#9E9284]">
                    1. Pilih Tata Letak Template
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'arch' as const, label: 'Editorial Arch' },
                      { id: 'polaroid' as const, label: 'Polaroid Duo' },
                      { id: 'filmstrip' as const, label: 'Filmstrip 3-Frame' },
                      { id: 'grid4' as const, label: 'Grid 4-Slot' },
                    ].map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setCollageLayout(tpl.id)}
                        className={`rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                          collageLayout === tpl.id
                            ? 'bg-[#241E19] dark:bg-[#D49B4B] text-[#FAF6F0] dark:text-[#171310] shadow-sm'
                            : 'border border-[#D8CFC0] dark:border-[#322C26] bg-[#FAF6F0] dark:bg-[#1A1714] text-[#4A4139] dark:text-[#C5B9AA] hover:border-[#241E19] dark:hover:border-[#B47B38]'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ASYMMETRIC BENTO FEATURE SHOWCASE */}
        <section id="fitur" className="w-full px-4 sm:px-6 lg:px-10 py-20 sm:py-28">
          <Reveal className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                Kurasi Fitur Studio
              </p>
              <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                Dirancang untuk merawat cerita, bukan sekadar menumpuk file.
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
              Setiap alat di dalam GALERI KAMERA dibangun agar foto Anda terasa hangat, tertata rapi, dan mudah dinikmati kembali bersama orang terdekat.
            </p>
          </Reveal>

          {/* Bento Grid: 2 Large Hero Cards + 4 Compact Cards */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Large Bento Card 1 */}
            <Reveal delay={0} className="md:col-span-7">
              <article className="group h-full rounded-3xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] p-7 sm:p-8 shadow-xs hover:shadow-xl hover:shadow-[#241E19]/8 hover:border-[#B47B38]/50 transition-all duration-300 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#241E19] dark:bg-[#D49B4B] text-[#E5B66E] dark:text-[#171310] transition-transform duration-300 group-hover:scale-105">
                    <BookOpen className="w-5 h-5" />
                  </span>
                  <span className="rounded-full border border-[#E2D9CB] dark:border-[#2E2822] bg-[#F7F3EC] dark:bg-[#211C17] px-3 py-1 text-[11px] font-semibold text-[#5E544A] dark:text-[#C5B9AA]">
                    6 Tema Kertas · 4 Musik Ambient
                  </span>
                </div>
                <div className="space-y-2.5">
                  <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                    Flipbook Album Full-Bleed &amp; Audio Latar
                  </h3>
                  <p className="text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E] max-w-xl">
                    Ubah album foto liburan, pernikahan, atau jurnal harian menjadi buku digital yang bisa dibolak-balik secara interaktif lengkap dengan alunan melodi Web Audio tanpa perlu mengunduh file MP3.
                  </p>
                </div>
              </article>
            </Reveal>

            {/* Large Bento Card 2 */}
            <Reveal delay={90} className="md:col-span-5">
              <article className="group h-full rounded-3xl border border-[#2E2822] bg-[#241E19] dark:bg-[#1E1915] text-[#FAF6F0] p-7 sm:p-8 shadow-xs hover:shadow-xl hover:border-[#D49B4B]/50 transition-all duration-300 flex flex-col justify-between gap-6">
                <div className="flex items-start justify-between gap-4">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF6F0]/10 text-[#E5B66E] transition-transform duration-300 group-hover:scale-105">
                    <Grid2X2 className="w-5 h-5" />
                  </span>
                  <span className="rounded-full border border-[#FAF6F0]/15 bg-[#FAF6F0]/6 px-3 py-1 text-[11px] font-semibold text-[#E5B66E]">
                    50 Template Kanvas
                  </span>
                </div>
                <div className="space-y-2.5">
                  <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#FAF6F0]">
                    Studio Kolase Editorial
                  </h3>
                  <p className="text-sm leading-relaxed text-[#D5C9BA]">
                    Susun 2 hingga 9 foto dalam tata letak polaroid, filmstrip, atau lengkung majalah. Atur posisi tiap foto lalu ekspor resolusi tinggi siap cetak.
                  </p>
                </div>
              </article>
            </Reveal>

            {/* 4 Supporting Cards */}
            {[
              {
                icon: FolderLock,
                tag: 'Kode Akses & QR',
                title: 'Album Bertingkat & Privat',
                desc: 'Buat sub-album bersarang tanpa batas, kunci folder pribadi dengan PIN ter-hash, dan bagikan via tautan berbatas waktu.',
              },
              {
                icon: SlidersHorizontal,
                tag: 'EXIF Native',
                title: 'Editor Foto & Preset Warna',
                desc: 'Atur pencahayaan, kehangatan, vignette, crop multi-rasio, serta baca informasi lensa & ISO kamera secara otomatis.',
              },
              {
                icon: Cloud,
                tag: 'Resumable 45 MB',
                title: 'Sinkron Google Drive 2-Arah',
                desc: 'Seluruh folder album tersinkron rapi ke folder GALERI KAMERA di Google Drive pribadi Anda tanpa mengorbankan kualitas asli.',
              },
              {
                icon: Smartphone,
                tag: 'Installable PWA',
                title: 'Linimasa & Unduh Arsip ZIP',
                desc: 'Pasang di layar utama ponsel atau desktop, jelajahi foto berdasarkan bulan, dan unduh satu album sekaligus dalam format ZIP.',
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <Reveal key={item.title} delay={150 + idx * 70} className="md:col-span-6 lg:col-span-3">
                  <article className="group h-full rounded-3xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] p-6 shadow-xs hover:shadow-lg hover:-translate-y-1 hover:border-[#B47B38]/45 transition-all duration-300 flex flex-col justify-between gap-5">
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFE9DF] dark:bg-[#241F1A] text-[#241E19] dark:text-[#E2B26B] group-hover:bg-[#241E19] group-hover:text-[#FAF6F0] dark:group-hover:bg-[#D49B4B] dark:group-hover:text-[#171310] transition-colors">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8F8377] dark:text-[#8E8275]">
                          {item.tag}
                        </span>
                      </div>
                      <h3 className="font-editorial text-xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                        {item.desc}
                      </p>
                    </div>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* 4. ALUR KERJA 3 LANGKAH & PERBANDINGAN SINGKAT */}
        <section
          id="cara-kerja"
          className="border-t border-[#E2D9CB] dark:border-[#2A241E] bg-[#EFE9DF]/65 dark:bg-[#171411]/70 py-20 sm:py-28"
        >
          <div className="w-full px-4 sm:px-6 lg:px-10 space-y-20">
            {/* Alur Kerja 3 Langkah */}
            <div>
              <Reveal className="max-w-2xl space-y-3 mb-12">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                  Alur Kerja Sederhana
                </p>
                <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                  Dari kamera ke buku cerita dalam tiga langkah.
                </h2>
              </Reveal>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {[
                  {
                    step: '01',
                    icon: UploadCloud,
                    title: 'Unggah & Kurasi Resolusi Asli',
                    desc: 'Tarik foto dari ponsel atau kamera Anda. Informasi lensa, bukaan, ISO, dan tanggal pemotretan terbaca otomatis tanpa kompresi merusak.',
                  },
                  {
                    step: '02',
                    icon: BookOpen,
                    title: 'Rangkai Flipbook & Kolase',
                    desc: 'Pilih album mana pun untuk langsung dibaca sebagai Flipbook 3D full-bleed atau susun ke dalam 50 template kolase siap cetak.',
                  },
                  {
                    step: '03',
                    icon: Cloud,
                    title: 'Tersimpan di Google Drive Anda',
                    desc: 'Semua album tersinkron otomatis ke folder GALERI KAMERA di Google Drive pribadi Anda dan siap dibagikan via QR atau PIN privat.',
                  },
                ].map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <Reveal key={item.step} delay={idx * 90}>
                      <div className="relative h-full rounded-3xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] p-7 space-y-4 shadow-xs">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#B47B38]/15 text-[#9C672A] dark:text-[#E2B26B]">
                            <Icon className="w-5 h-5" />
                          </span>
                          <span className="font-editorial text-3xl font-bold text-[#D5C9BA] dark:text-[#3A322B]">
                            {item.step}
                          </span>
                        </div>
                        <h3 className="font-editorial text-2xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                          {item.title}
                        </h3>
                        <p className="text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                          {item.desc}
                        </p>
                      </div>
                    </Reveal>
                  );
                })}
              </div>
            </div>

            {/* Tabel Perbandingan Singkat */}
            <Reveal>
              <div className="rounded-3xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] overflow-hidden shadow-sm">
                <div className="p-6 sm:p-8 border-b border-[#E2D9CB] dark:border-[#2A241E] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B] mb-1">
                      Mengapa GALERI KAMERA?
                    </p>
                    <h3 className="font-editorial text-2xl sm:text-4xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                      Perbandingan dengan Penyimpanan Foto Biasa
                    </h3>
                  </div>
                  <span className="text-xs text-[#7A6F64] dark:text-[#9E9284]">
                    Dirancang khusus untuk fotografer &amp; arsip keluarga
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[#E2D9CB] dark:border-[#2A241E] bg-[#F4EFE6] dark:bg-[#14110E] text-xs uppercase tracking-wider text-[#7A6F64] dark:text-[#9E9284]">
                        <th className="py-4 px-6 font-semibold">Aspek Fitur</th>
                        <th className="py-4 px-6 font-bold text-[#231E19] dark:text-[#E2B26B]">
                          GALERI KAMERA
                        </th>
                        <th className="py-4 px-6 font-semibold">Galeri / Cloud Biasa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8E0D4] dark:divide-[#26211B]">
                      {[
                        {
                          feature: 'Kualitas & Metadata EXIF',
                          ours: 'Resolusi asli terjaga + pembacaan lensa, shutter & ISO otomatis',
                          others: 'Sering dikompresi otomatis & info kamera tersembunyi',
                        },
                        {
                          feature: 'Pengalaman Menikmati Foto',
                          ours: 'Buku Flipbook 3D Full-Bleed, musik ambient & Studio Kolase',
                          others: 'Sekadar daftar kotak (grid) statis tanpa kurasi cerita',
                        },
                        {
                          feature: 'Kepemilikan Penyimpanan',
                          ours: 'Langsung di folder Google Drive pribadi Anda (scope drive.file)',
                          others: 'Terkunci di ekosistem tertutup vendor pihak ketiga',
                        },
                        {
                          feature: 'Privasi & Keamanan Album',
                          ours: '0% iklan, tanpa pelacakan AI, kunci PIN ter-hash & QR berbatas waktu',
                          others: 'Dipindai algoritma iklan atau membutuhkan langganan mahal',
                        },
                      ].map((row) => (
                        <tr key={row.feature} className="hover:bg-[#F7F3EC]/75 dark:hover:bg-[#211C17]/50 transition-colors">
                          <td className="py-4 px-6 font-medium text-[#231E19] dark:text-[#F5EFE6]">
                            {row.feature}
                          </td>
                          <td className="py-4 px-6 text-[#362E27] dark:text-[#E2D8CA]">
                            <span className="inline-flex items-start gap-2">
                              <Check className="w-4 h-4 text-[#8C6D3F] dark:text-[#D49B4B] shrink-0 mt-0.5" />
                              <span>{row.ours}</span>
                            </span>
                          </td>
                          <td className="py-4 px-6 text-[#7A6F64] dark:text-[#9E9284]">
                            <span className="inline-flex items-start gap-2">
                              <X className="w-4 h-4 text-[#B5A99B] dark:text-[#574E45] shrink-0 mt-0.5" />
                              <span>{row.others}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* PRIVACY & GOOGLE DRIVE OWNERSHIP */}
        <section
          id="privasi"
          className="border-t border-[#E2D9CB] dark:border-[#2A241E] bg-[#FAF6F0]/60 dark:bg-[#15120F]/60 py-20 sm:py-28"
        >
          <div className="w-full px-4 sm:px-6 lg:px-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <Reveal className="lg:col-span-6 space-y-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8C6D3F] dark:text-[#D49B4B]">
                  Kepemilikan Data &amp; Privasi
                </p>
                <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6] [text-wrap:balance]">
                  Tanpa iklan. Tanpa algoritma. Sepenuhnya dalam kendali Anda.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                  GALERI KAMERA menghubungkan pengalaman kurasi visual modern dengan penyimpanan Google Drive Anda sendiri, sehingga kenangan keluarga maupun portofolio Anda tetap aman selamanya.
                </p>

                <ul className="space-y-3 pt-2">
                  {[
                    'Album privat terisolasi penuh dengan perlindungan kode PIN ter-hash.',
                    'Scope Google Drive terbatas (drive.file) — hanya mengakses folder GALERI KAMERA yang Anda buat.',
                    'Manajemen peran kolaborasi (Admin, Kontributor, Penonton) dengan undangan QR sementara.',
                    'Tempat Sampah dengan pemulihan 1-klik serta ekspor cadangan metadata JSON kapan saja.',
                  ].map((point) => (
                    <li key={point} className="flex items-start gap-3 text-sm text-[#362E27] dark:text-[#E2D8CA]">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#B47B38]/15 text-[#9C672A] dark:text-[#D49B4B]">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </Reveal>

              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    icon: ShieldCheck,
                    title: 'Gerbang Privasi Galeri',
                    desc: 'Kunci seluruh akses galeri agar hanya dapat dibuka oleh anggota yang telah terautentikasi.',
                  },
                  {
                    icon: Layers,
                    title: 'Arsitektur Fleksibel',
                    desc: 'Mendukung penyimpanan server SQLite maupun sinkronisasi cloud dan penyimpanan lokal browser.',
                  },
                  {
                    icon: QrCode,
                    title: 'Undangan & Berbagi QR',
                    desc: 'Bagikan album acara atau Flipbook lewat kode QR yang dapat diatur masa berlakunya.',
                  },
                  {
                    icon: Cloud,
                    title: 'Sinkronisasi Real-Time',
                    desc: 'Setiap foto baru dan perubahan album langsung diperbarui ke seluruh perangkat secara instan.',
                  },
                ].map((card, idx) => {
                  const Icon = card.icon;
                  return (
                    <Reveal key={card.title} delay={idx * 80}>
                      <div className="h-full rounded-2xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] p-6 space-y-3 hover:-translate-y-1 transition-transform duration-300">
                        <Icon className="w-6 h-6 text-[#9C672A] dark:text-[#D49B4B]" />
                        <h3 className="font-editorial text-xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                          {card.title}
                        </h3>
                        <p className="text-xs sm:text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E]">
                          {card.desc}
                        </p>
                      </div>
                    </Reveal>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 5. FAQ INTERAKTIF (PERTANYAAN UMUM) */}
        <section
          id="faq"
          className="border-t border-[#E2D9CB] dark:border-[#2A241E] w-full px-4 sm:px-6 lg:px-10 py-20 sm:py-24"
        >
          <div className="mx-auto max-w-3xl">
            <Reveal className="text-center space-y-3 mb-12">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#DED5C7] dark:border-[#2E2822] bg-[#FAF6F0] dark:bg-[#1A1714] px-3.5 py-1 text-[11px] font-semibold uppercase tracking-widest text-[#9C672A] dark:text-[#D49B4B]">
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Pertanyaan Umum</span>
              </div>
              <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight text-[#231E19] dark:text-[#F5EFE6]">
                Hal yang sering ditanyakan.
              </h2>
            </Reveal>

            <div className="space-y-3">
              {[
                {
                  q: 'Apakah file foto saya tetap aman jika saya berhenti menggunakan aplikasi ini?',
                  a: 'Ya, 100% aman. Setiap foto yang Anda sinkronkan tersimpan langsung di dalam folder "GALERI KAMERA" pada akun Google Drive pribadi Anda dengan format dan nama file asli, sehingga tetap dapat diakses kapan saja melalui Google Drive.',
                },
                {
                  q: 'Apakah GALERI KAMERA bisa mengakses file lain di Google Drive saya?',
                  a: 'Tidak. Kami menggunakan izin akses terbatas Google Drive (scope drive.file), yang secara teknis membatasi aplikasi hanya dapat membaca dan mengelola folder serta file yang dibuat oleh GALERI KAMERA sendiri.',
                },
                {
                  q: 'Berapa ukuran maksimal foto yang dapat diunggah?',
                  a: 'Aplikasi mendukung unggahan bertahap (resumable upload) hingga 45 MB per file—cukup untuk file JPEG resolusi penuh dari kamera mirrorless/DSLR maupun hasil ekspor olah warna.',
                },
                {
                  q: 'Apakah aplikasi ini bisa dipasang di HP dan dibuka saat koneksi lambat?',
                  a: 'Bisa. GALERI KAMERA mendukung teknologi Progressive Web App (PWA) sehingga dapat dipasang langsung ke layar utama Android, iOS, maupun Desktop dan menyimpan cache tampilan agar tetap ringan dibuka.',
                },
              ].map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <Reveal key={faq.q} delay={idx * 60}>
                    <div className="rounded-2xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#181512] overflow-hidden transition-colors">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left font-medium text-[#231E19] dark:text-[#F5EFE6] hover:bg-[#F4EFE6] dark:hover:bg-[#211C17] transition-colors"
                      >
                        <span className="font-editorial text-lg sm:text-xl font-semibold">{faq.q}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-[#7A6F64] shrink-0 transition-transform duration-300 ${
                            isOpen ? 'rotate-180 text-[#9C672A] dark:text-[#D49B4B]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-6 pb-5 pt-1 text-sm leading-relaxed text-[#5C5248] dark:text-[#B8AC9E] border-t border-[#E8E0D4] dark:border-[#26211B]">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* FINAL CALL TO ACTION */}
        <section className="w-full px-4 sm:px-6 lg:px-10 py-16 sm:py-24">
          <Reveal>
            <div className="relative overflow-hidden rounded-3xl bg-[#241E19] dark:bg-[#1A1613] border border-[#352D26] px-6 py-14 sm:px-14 sm:py-20 text-center text-[#FAF6F0] shadow-2xl">
              <div
                aria-hidden="true"
                className="animate-float-slow pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-[#D49B4B]/20 blur-3xl"
              />
              <div className="relative mx-auto max-w-2xl space-y-6">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[#E5B66E]">
                  Mulai Ruang Anda
                </p>
                <h2 className="font-editorial text-3xl sm:text-5xl font-semibold tracking-tight [text-wrap:balance]">
                  Abadikan hari ini, buka kembali sebagai buku cerita esok hari.
                </h2>
                <p className="text-sm sm:text-base text-[#D5C9BA] leading-relaxed">
                  Gratis untuk memulai. Buat album pertama Anda, hubungkan Google Drive jika diinginkan, dan nikmati pengalaman galeri yang tenang.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {isSignedIn ? (
                    <button
                      type="button"
                      onClick={onEnterGallery}
                      className="group inline-flex h-12 items-center gap-2 rounded-full bg-[#D49B4B] hover:bg-[#E2AD60] px-7 text-sm font-semibold text-[#171310] transition-all hover:-translate-y-0.5"
                    >
                      <span>Buka Galeri Sekarang</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('register')}
                        className="group inline-flex h-12 items-center gap-2 rounded-full bg-[#D49B4B] hover:bg-[#E2AD60] px-7 text-sm font-semibold text-[#171310] transition-all hover:-translate-y-0.5"
                      >
                        <span>Daftar Gratis Sekarang</span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('login')}
                        className="inline-flex h-12 items-center gap-2 rounded-full border border-[#FAF6F0]/25 bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/15 px-7 text-sm font-semibold text-[#FAF6F0] backdrop-blur-sm transition-all"
                      >
                        <span>Masuk ke Akun</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      {/* Editorial Footer */}
      <footer className="border-t border-[#E2D9CB] dark:border-[#2A241E] bg-[#F7F3EC] dark:bg-[#12100E] font-sans-ui">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#7A6F64] dark:text-[#9E9284]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#241E19] dark:bg-[#D49B4B] text-[#E5B66E] dark:text-[#171310]">
              <Camera className="w-3.5 h-3.5" />
            </span>
            <span className="font-editorial text-base font-bold text-[#231E19] dark:text-[#F5EFE6]">
              GALERI KAMERA
            </span>
            <span>· Arsip Foto, Flipbook &amp; Studio Kolase</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-[#231E19] dark:hover:text-[#F5EFE6] transition-colors"
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[#231E19] dark:hover:text-[#F5EFE6] transition-colors"
            >
              Ketentuan Layanan
            </button>
          </div>
        </div>
      </footer>

      {/* ADMIN CURATION DRAWER / MODAL */}
      {isAdmin && isAdminDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pengaturan Kurasi Foto Landing Page"
          className="fixed inset-0 z-50 flex items-center justify-end bg-[#120F0C]/65 backdrop-blur-xs font-sans-ui"
        >
          <div className="relative flex h-full w-full max-w-2xl flex-col bg-[#F7F3EC] dark:bg-[#15120F] text-[#231E19] dark:text-[#F5EFE6] shadow-2xl border-l border-[#E2D9CB] dark:border-[#2A241E]">
            {/* Header Drawer */}
            <div className="flex items-center justify-between gap-4 border-b border-[#E2D9CB] dark:border-[#2A241E] px-6 py-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9C672A] dark:text-[#D49B4B]">
                  Panel Kurasi Admin
                </p>
                <h2 className="font-editorial text-2xl font-semibold text-[#231E19] dark:text-[#F5EFE6]">
                  Atur Foto Tampil Landing Page
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAdminDrawerOpen(false)}
                aria-label="Tutup panel kurasi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D8CFC0] dark:border-[#322C26] hover:bg-[#EFE9DF] dark:hover:bg-[#231E1A] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Drawer */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Mode Sumber Foto */}
              <div className="rounded-2xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#1A1714] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#7A6F64] dark:text-[#9E9284]">
                    Mode Pemilihan Foto
                  </span>
                  <div className="inline-flex rounded-full border border-[#E2D9CB] dark:border-[#2E2822] bg-[#EFE9DF] dark:bg-[#12100E] p-1">
                    <button
                      type="button"
                      onClick={() => setCurationConfig((prev) => ({ ...prev, mode: 'auto' }))}
                      className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-all ${
                        curationConfig.mode === 'auto'
                          ? 'bg-[#241E19] dark:bg-[#D49B4B] text-[#FAF6F0] dark:text-[#171310]'
                          : 'text-[#5C5248] dark:text-[#9E9284]'
                      }`}
                    >
                      Otomatis (6 Terbaru)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurationConfig((prev) => ({ ...prev, mode: 'manual' }))}
                      className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-all ${
                        curationConfig.mode === 'manual'
                          ? 'bg-[#241E19] dark:bg-[#D49B4B] text-[#FAF6F0] dark:text-[#171310]'
                          : 'text-[#5C5248] dark:text-[#9E9284]'
                      }`}
                    >
                      Kurasi Manual ({curationConfig.selectedPhotoIds.length})
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#5C5248] dark:text-[#B8AC9E] leading-relaxed">
                  {curationConfig.mode === 'auto'
                    ? 'Landing page akan otomatis menampilkan 6 foto terbaru yang berbeda dari galeri.'
                    : 'Pilih foto dari daftar di bawah dan atur urutannya untuk ditampilkan di Flipbook, Dinding Pameran (maks. 6 foto pertama), dan Studio Kolase.'}
                </p>
              </div>

              {/* Urutan Foto Terpilih (Jika Mode Manual) */}
              {curationConfig.mode === 'manual' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5248] dark:text-[#C5B9AA]">
                      Urutan Foto Terpilih ({curationConfig.selectedPhotoIds.length})
                    </h3>
                    {curationConfig.selectedPhotoIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCurationConfig((prev) => ({ ...prev, selectedPhotoIds: [] }))}
                        className="text-xs font-medium text-[#A84D37] dark:text-[#E08A73] hover:underline"
                      >
                        Kosongkan Pilihan
                      </button>
                    )}
                  </div>

                  {curationConfig.selectedPhotoIds.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#D8CFC0] dark:border-[#322C26] p-5 text-center text-xs text-[#7A6F64] dark:text-[#9E9284]">
                      Belum ada foto dipilih. Klik foto pada daftar galeri di bawah untuk menambahkannya.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {curationConfig.selectedPhotoIds.map((id, idx) => {
                        const photo = adminAvailablePhotos.find((p) => p.id === id);
                        if (!photo) return null;
                        return (
                          <div
                            key={id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4] dark:bg-[#1A1714] p-2.5"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B47B38]/15 font-mono text-xs font-bold text-[#8C5B22] dark:text-[#E2B26B]">
                                {idx + 1}
                              </span>
                              <img
                                src={photo.thumbUrl}
                                alt={photo.title}
                                className="h-11 w-11 rounded-lg object-cover shrink-0 bg-[#E8E0D4] dark:bg-[#231E1A]"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#231E19] dark:text-[#F5EFE6] truncate">
                                  {photo.title}
                                </p>
                                <p className="text-[11px] text-[#7A6F64] dark:text-[#9E9284] truncate">
                                  {photo.album} {idx < 6 ? '· Tampil di Dinding Pameran' : '· Flipbook & Kolase'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveCuratedPhoto(idx, -1)}
                                title="Geser naik"
                                className="rounded-lg border border-[#E2D9CB] dark:border-[#2E2822] px-2 py-1 text-xs disabled:opacity-30 hover:bg-[#EFE9DF] dark:hover:bg-[#231E1A]"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === curationConfig.selectedPhotoIds.length - 1}
                                onClick={() => moveCuratedPhoto(idx, 1)}
                                title="Geser turun"
                                className="rounded-lg border border-[#E2D9CB] dark:border-[#2E2822] px-2 py-1 text-xs disabled:opacity-30 hover:bg-[#EFE9DF] dark:hover:bg-[#231E1A]"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSelectCuratedPhoto(id)}
                                title="Hapus dari daftar"
                                className="rounded-lg p-1.5 text-[#A84D37] dark:text-[#E08A73] hover:bg-[#A84D37]/10"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Pencarian & Katalog Foto Galeri */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5248] dark:text-[#C5B9AA]">
                    Pilih dari Katalog Galeri ({filteredAdminPhotos.length})
                  </h3>
                  <input
                    type="search"
                    value={adminSearchQuery}
                    onChange={(e) => setAdminSearchQuery(e.target.value)}
                    placeholder="Cari judul foto atau album..."
                    className="w-full sm:w-60 rounded-full border border-[#D8CFC0] dark:border-[#322C26] bg-[#FCF9F4] dark:bg-[#1A1714] px-3.5 py-1.5 text-xs focus:border-[#B47B38] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {filteredAdminPhotos.map((photo) => {
                    const selectedIdx = curationConfig.selectedPhotoIds.indexOf(photo.id);
                    const isSelected = selectedIdx !== -1;
                    const isPresetPhoto = curationConfig.presetPhotoId === photo.id;

                    return (
                      <div
                        key={photo.id}
                        className={`group relative rounded-xl border overflow-hidden bg-[#FCF9F4] dark:bg-[#1A1714] transition-all ${
                          isSelected
                            ? 'border-[#B47B38] ring-2 ring-[#B47B38]/30'
                            : 'border-[#E2D9CB] dark:border-[#2A241E] hover:border-[#9E9284]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSelectCuratedPhoto(photo.id)}
                          className="block w-full text-left focus-visible:outline-none"
                        >
                          <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#E8E0D4] dark:bg-[#231E1A]">
                            <img
                              src={photo.thumbUrl}
                              alt={photo.title}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <span
                              className={`absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold shadow-md ${
                                isSelected
                                  ? 'bg-[#D49B4B] text-[#171310]'
                                  : 'bg-[#181410]/65 text-[#FAF6F0]/85 backdrop-blur-xs'
                              }`}
                            >
                              {isSelected ? selectedIdx + 1 : '+'}
                            </span>
                          </div>
                          <div className="p-2.5">
                            <p className="text-xs font-semibold text-[#231E19] dark:text-[#F5EFE6] truncate">
                              {photo.title}
                            </p>
                            <p className="text-[10px] text-[#7A6F64] dark:text-[#9E9284] truncate">
                              {photo.album}
                            </p>
                          </div>
                        </button>

                        {/* Tombol Jadikan Foto Uji Preset Warna */}
                        <div className="border-t border-[#E8E0D4] dark:border-[#26211B] px-2.5 py-1.5 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() =>
                              setCurationConfig((prev) => ({
                                ...prev,
                                presetPhotoId: prev.presetPhotoId === photo.id ? undefined : photo.id,
                              }))
                            }
                            className={`text-[10px] font-semibold transition-colors ${
                              isPresetPhoto
                                ? 'text-[#9C672A] dark:text-[#E2B26B]'
                                : 'text-[#8F8377] hover:text-[#231E19] dark:hover:text-[#F5EFE6]'
                            }`}
                          >
                            {isPresetPhoto ? '★ Foto Uji Preset' : 'Jadikan Foto Uji Preset'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Footer Drawer */}
            <div className="border-t border-[#E2D9CB] dark:border-[#2A241E] bg-[#FCF9F4]/95 dark:bg-[#181512]/95 px-6 py-4 space-y-2.5">
              {adminSaveFeedback && (
                <p className="text-xs font-medium text-[#8C6D3F] dark:text-[#E2B26B]">
                  {adminSaveFeedback}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleResetCuration}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#D8CFC0] dark:border-[#322C26] px-4 text-xs font-semibold text-[#4A4139] dark:text-[#C5B9AA] hover:bg-[#EFE9DF] dark:hover:bg-[#231E1A] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Otomatis</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveCuration}
                  disabled={isSavingConfig}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-[#241E19] dark:bg-[#D49B4B] hover:bg-[#382F27] dark:hover:bg-[#E2AD60] px-6 text-xs font-semibold text-[#FAF6F0] dark:text-[#171310] shadow-sm transition-all disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Default wrapper agar komponen dapat langsung di-render & di-preview */
export default function App() {
  const [isDark, setIsDark] = useState(false);

  return (
    <div className={isDark ? 'dark' : ''}>
      <LandingPage
        isDark={isDark}
        isAdmin={true}
        canExploreDemo={true}
        isSignedIn={false}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />
    </div>
  );
}