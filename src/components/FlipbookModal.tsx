import {
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  Maximize2,
  Minimize2,
  Music,
  Palette,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AMBIENT_TRACKS, type AmbientTrackId, ambientMusic } from '../lib/ambientMusic';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { PhotoItem } from '../types/gallery';

interface FlipbookModalProps {
  isOpen: boolean;
  title: string;
  photos: PhotoItem[];
  onClose: () => void;
}

interface BookTheme {
  id: string;
  name: string;
  stageBg: string;
  coverBg: string;
  pageBg: string;
  textColor: string;
  accentColor: string;
}

const BOOK_THEMES: BookTheme[] = [
  { id: 'ivory', name: 'Ivory Classic', stageBg: 'from-stone-900 via-stone-800 to-neutral-900', coverBg: 'from-indigo-950 via-indigo-900 to-slate-900', pageBg: '#fcfaf5', textColor: '#292524', accentColor: '#4f46e5' },
  { id: 'rose', name: 'Velvet Rose', stageBg: 'from-rose-950 via-neutral-900 to-stone-950', coverBg: 'from-rose-900 via-pink-900 to-rose-950', pageBg: '#fff8f9', textColor: '#4c0519', accentColor: '#e11d48' },
  { id: 'parchment', name: 'Vintage Journal', stageBg: 'from-amber-950 via-stone-900 to-neutral-950', coverBg: 'from-amber-900 via-stone-800 to-amber-950', pageBg: '#f6efe2', textColor: '#422006', accentColor: '#b45309' },
  { id: 'midnight', name: 'Midnight Gold', stageBg: 'from-slate-950 via-indigo-950 to-neutral-950', coverBg: 'from-slate-900 via-neutral-900 to-indigo-950', pageBg: '#18181b', textColor: '#f5f5f4', accentColor: '#fbbf24' },
  { id: 'sakura', name: 'Sakura Diary', stageBg: 'from-pink-950/90 via-stone-900 to-purple-950', coverBg: 'from-pink-700 via-rose-600 to-fuchsia-800', pageBg: '#fff5f8', textColor: '#701a75', accentColor: '#ec4899' },
  { id: 'sage', name: 'Botanical Sage', stageBg: 'from-emerald-950 via-stone-900 to-neutral-950', coverBg: 'from-emerald-900 via-teal-900 to-stone-900', pageBg: '#f4f7f2', textColor: '#14532d', accentColor: '#059669' },
];

type BookPage =
  | { kind: 'cover'; title: string; count: number; coverPhoto?: PhotoItem }
  | { kind: 'photo'; photo: PhotoItem; index: number }
  | { kind: 'back'; title: string };

export function FlipbookModal({ isOpen, title, photos, onClose }: FlipbookModalProps) {
  const [theme, setTheme] = useState<BookTheme>(BOOK_THEMES[0]);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [flipDirection, setFlipDirection] = useState<'next' | 'prev' | null>(null);
  const [zoom, setZoom] = useState(1);
  const [isAutoplay, setIsAutoplay] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [showThemes, setShowThemes] = useState(false);
  const [showMusicMenu, setShowMusicMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // Ambient music state (Feature 5)
  const [trackId, setTrackId] = useState<AmbientTrackId>('off');
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [isMuted, setIsMuted] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (isMobile && zoom !== 1) {
      setZoom(1);
    }
  }, [isMobile, zoom]);

  // Build ordered book pages
  const pages = useMemo<BookPage[]>(() => {
    const list: BookPage[] = [
      { kind: 'cover', title: title || 'GALERI KAMERA', count: photos.length, coverPhoto: photos[0] },
      ...photos.map((photo, idx) => ({ kind: 'photo' as const, photo, index: idx })),
      { kind: 'back', title: title || 'GALERI KAMERA' },
    ];
    return list;
  }, [photos, title]);

  // On desktop, show 2 pages per spread; on mobile, show 1 page per spread
  const spreads = useMemo(() => {
    if (isMobile) {
      return pages.map((p) => [p] as BookPage[]);
    }
    const pairs: BookPage[][] = [];
    // Spread 0: Cover alone on right (like FlipHTML5 real book opening)
    pairs.push([pages[0]]);
    for (let i = 1; i < pages.length; i += 2) {
      if (i + 1 < pages.length) {
        pairs.push([pages[i], pages[i + 1]]);
      } else {
        pairs.push([pages[i]]);
      }
    }
    return pairs;
  }, [pages, isMobile]);

  const safeSpreadIdx = Math.min(spreadIndex, Math.max(0, spreads.length - 1));
  const currentSpread = spreads[safeSpreadIdx] || [];
  const flipTimerRef = useRef<number | null>(null);
  const safeSpreadIdxRef = useRef(safeSpreadIdx);
  safeSpreadIdxRef.current = safeSpreadIdx;

  const scheduleFlipClear = useCallback(() => {
    if (flipTimerRef.current !== null) {
      window.clearTimeout(flipTimerRef.current);
    }
    flipTimerRef.current = window.setTimeout(() => {
      setFlipDirection(null);
      flipTimerRef.current = null;
    }, 360);
  }, []);

  const goToSpread = useCallback(
    (nextIdx: number, dir: 'next' | 'prev') => {
      if (nextIdx < 0 || nextIdx >= spreads.length || nextIdx === safeSpreadIdx) return;
      ambientMusic.playPageFlipSound();
      setFlipDirection(dir);
      setSpreadIndex(nextIdx);
      scheduleFlipClear();
    },
    [spreads.length, safeSpreadIdx, scheduleFlipClear]
  );

  const nextSpread = useCallback(() => {
    if (safeSpreadIdx < spreads.length - 1) {
      goToSpread(safeSpreadIdx + 1, 'next');
    } else {
      setIsAutoplay(false);
    }
  }, [safeSpreadIdx, spreads.length, goToSpread]);

  const prevSpread = useCallback(() => {
    if (safeSpreadIdx > 0) {
      goToSpread(safeSpreadIdx - 1, 'prev');
    }
  }, [safeSpreadIdx, goToSpread]);

  // Reset state & stop music when modal closes OR unmounts
  useEffect(() => {
    if (!isOpen) {
      ambientMusic.stop();
      setTrackId('off');
      setIsAutoplay(false);
      setZoom(1);
      setSpreadIndex(0);
      setShowMusicMenu(false);
      setShowThemes(false);
      setShowThumbnails(false);
    }
    return () => {
      ambientMusic.stop();
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }
    };
  }, [isOpen]);

  // Sync fullscreen state when user exits fullscreen via Esc or browser UI
  useEffect(() => {
    if (!isOpen) return;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isOpen]);

  // Autoplay timer (pure state updates without side effects inside updater)
  useEffect(() => {
    if (!isOpen || !isAutoplay) return;
    const id = window.setInterval(() => {
      const curr = safeSpreadIdxRef.current;
      if (curr >= spreads.length - 1) {
        setIsAutoplay(false);
        return;
      }
      ambientMusic.playPageFlipSound();
      setFlipDirection('next');
      setSpreadIndex(curr + 1);
      scheduleFlipClear();
    }, 3600);
    return () => window.clearInterval(id);
  }, [isOpen, isAutoplay, spreads.length, scheduleFlipClear]);

  // Keyboard navigation + Escape close
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        nextSpread();
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevSpread();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, nextSpread, prevSpread, onClose]);

  // Sync music track & volume
  const handleSelectTrack = (id: AmbientTrackId) => {
    setTrackId(id);
    ambientMusic.setVolume(musicVolume);
    ambientMusic.setMuted(isMuted);
    ambientMusic.start(id);
  };

  const handleToggleAutoplay = () => {
    setIsAutoplay((prev) => {
      const next = !prev;
      // Optional gentle auto-start music when starting slideshow if currently off? Keep user control explicit or hint
      return next;
    });
  };

  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  if (!isOpen) return null;

  const renderPageContent = (page: BookPage, side: 'left' | 'right' | 'single') => {
    const spineShadow =
      side === 'left'
        ? 'shadow-[inset_-18px_0_28px_-14px_rgba(0,0,0,0.22)]'
        : side === 'right'
          ? 'shadow-[inset_18px_0_28px_-14px_rgba(0,0,0,0.22)]'
          : 'shadow-2xl';

    if (page.kind === 'cover') {
      return (
        <div
          className={`relative flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-r-xl rounded-l-sm bg-gradient-to-br ${theme.coverBg} p-6 sm:p-10 text-white shadow-2xl border border-white/15`}
        >
          <div className="w-full flex items-center justify-between text-[10px] uppercase tracking-[0.25em] text-white/60">
            <span>GALERI KAMERA</span>
            <span>EDISI FLIPBOOK</span>
          </div>

          <div className="my-4 flex flex-col items-center text-center">
            {page.coverPhoto && (
              <div className="mb-5 h-44 w-36 sm:h-56 sm:w-44 overflow-hidden rounded-lg border-4 border-white/90 shadow-2xl">
                <img src={page.coverPhoto.url} alt={page.title} className="h-full w-full object-cover" />
              </div>
            )}
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight">{page.title}</h1>
            <p className="mt-2 text-xs text-white/75">{page.count} Halaman Kenangan</p>
          </div>

          <button
            type="button"
            onClick={nextSpread}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-4 text-xs font-semibold text-white backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
          >
            Buka Buku <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    if (page.kind === 'back') {
      return (
        <div
          className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-l-xl rounded-r-sm bg-gradient-to-br ${theme.coverBg} p-8 text-center text-white shadow-2xl border border-white/15`}
        >
          <p className="text-[11px] uppercase tracking-[0.25em] text-white/55">Tamat</p>
          <h3 className="mt-2 font-editorial text-2xl font-bold">{page.title}</h3>
          <p className="mt-2 text-xs text-white/70 max-w-xs">
            Terima kasih telah membuka kenangan bersama GALERI KAMERA Flipbook.
          </p>
          <button
            type="button"
            onClick={() => goToSpread(0, 'prev')}
            className="mt-6 inline-flex h-10 items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 px-4 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            Kembali ke Sampul
          </button>
        </div>
      );
    }

    const formattedDate = new Date(page.photo.takenAt || page.photo.createdAt).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    return (
      <div
        style={{ backgroundColor: theme.pageBg, color: theme.textColor }}
        className={`relative flex h-full w-full flex-col justify-between p-4 sm:p-6 ${spineShadow} ${
          side === 'left' ? 'rounded-l-lg' : side === 'right' ? 'rounded-r-lg' : 'rounded-xl'
        }`}
      >
        {/* Subtle page header */}
        <div className="flex items-center justify-between text-[10px] uppercase tracking-widest opacity-55">
          <span className="truncate max-w-[70%]">{page.photo.albumName || title}</span>
          <span>{formattedDate}</span>
        </div>

        {/* Framed photo */}
        <div className="my-3 flex flex-1 items-center justify-center overflow-hidden rounded-md bg-black/5 p-1.5">
          <img
            src={page.photo.url}
            alt={page.photo.title}
            draggable={false}
            className="max-h-full max-w-full rounded object-contain shadow-sm"
          />
        </div>

        {/* Caption & page number */}
        <div className="space-y-1">
          <h3 className="font-book text-base sm:text-lg font-semibold leading-snug truncate">
            {page.photo.title}
          </h3>
          {page.photo.caption && (
            <p className="line-clamp-2 text-[11px] sm:text-xs opacity-75 leading-relaxed">
              {page.photo.caption}
            </p>
          )}
          <div className="pt-1 flex items-center justify-between text-[10px] opacity-50">
            <span>GALERI KAMERA</span>
            <span className="font-mono">Halaman {page.index + 1}</span>
          </div>
        </div>

        {/* Corner page-curl hover hint on right page */}
        {(side === 'right' || side === 'single') && safeSpreadIdx < spreads.length - 1 && (
          <button
            type="button"
            title="Balik ke halaman berikutnya"
            onClick={nextSpread}
            className="group absolute bottom-0 right-0 h-10 w-10 overflow-hidden rounded-br-lg"
          >
            <span className="absolute bottom-0 right-0 h-0 w-0 border-b-[26px] border-l-[26px] border-b-black/15 border-l-transparent transition-all group-hover:border-b-[38px] group-hover:border-l-[38px]" />
          </button>
        )}
      </div>
    );
  };

  const activeTrack = AMBIENT_TRACKS.find((t) => t.id === trackId);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-50 flex flex-col bg-gradient-to-br ${theme.stageBg} text-white select-none`}
    >
      {/* Top FlipHTML5-style Header */}
      <div className="pt-safe bg-black/30 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm sm:text-base font-semibold">{title || 'GALERI KAMERA Flipbook'}</h2>
            <p className="text-[11px] text-white/60 truncate">
              Lembar {safeSpreadIdx + 1} / {spreads.length} · {photos.length} Foto
              {trackId !== 'off' && ` · ♪ ${activeTrack?.label}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Flipbook"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center 3D Flipbook Stage */}
      <div
        className="flipbook-stage relative flex flex-1 min-h-0 items-center justify-center overflow-hidden px-3 sm:px-14 py-3 sm:py-4"
        onTouchStart={(e) => {
          swipeStartXRef.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (swipeStartXRef.current === null) return;
          const dx = e.changedTouches[0].clientX - swipeStartXRef.current;
          swipeStartXRef.current = null;
          if (dx < -45) nextSpread();
          else if (dx > 45) prevSpread();
        }}
      >
        {/* Left Nav Arrow */}
        <button
          type="button"
          disabled={safeSpreadIdx === 0}
          onClick={prevSpread}
          aria-label="Halaman sebelumnya"
          className="absolute left-2 sm:left-5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 hover:bg-black/75 border border-white/15 text-white disabled:opacity-25 transition-all"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Book Container with smooth zoom & 3D flip pulse */}
        <div
          style={{
            transform: `scale(${zoom}) rotateY(${
              flipDirection === 'next' ? '-6deg' : flipDirection === 'prev' ? '6deg' : '0deg'
            })`,
            transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`flipbook-sheet relative flex items-stretch justify-center shadow-[0_28px_70px_rgba(0,0,0,0.55)] ${
            currentSpread.length === 2
              ? 'w-full max-w-4xl h-full max-h-[68dvh] sm:max-h-[75dvh]'
              : 'w-full max-w-md h-full max-h-[68dvh] sm:max-h-[75dvh]'
          }`}
        >
          {currentSpread.length === 2 ? (
            <>
              <div className="w-1/2 h-full">{renderPageContent(currentSpread[0], 'left')}</div>
              {/* Realistic Center Spine */}
              <div className="w-[2px] bg-gradient-to-b from-black/35 via-black/15 to-black/35 shrink-0" />
              <div className="w-1/2 h-full">{renderPageContent(currentSpread[1], 'right')}</div>
            </>
          ) : currentSpread.length === 1 ? (
            <div className="w-full h-full">{renderPageContent(currentSpread[0], 'single')}</div>
          ) : null}
        </div>

        {/* Right Nav Arrow */}
        <button
          type="button"
          disabled={safeSpreadIdx >= spreads.length - 1}
          onClick={nextSpread}
          aria-label="Halaman berikutnya"
          className="absolute right-2 sm:right-5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 hover:bg-black/75 border border-white/15 text-white disabled:opacity-25 transition-all"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        {/* Floating Popovers: Themes */}
        {showThemes && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-white/15 bg-neutral-900/95 p-3 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold">Tema Kertas & Sampul</span>
              <button type="button" onClick={() => setShowThemes(false)} className="text-white/60 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {BOOK_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={`rounded-xl border p-2 text-left transition-all ${
                    theme.id === t.id ? 'border-indigo-400 bg-white/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <div className={`h-6 w-full rounded-md bg-gradient-to-r ${t.coverBg} mb-1 border border-white/15`} />
                  <span className="text-[11px] font-medium block truncate">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Floating Popover: Ambient Background Music (Feature 5) */}
        {showMusicMenu && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-sm rounded-2xl border border-white/15 bg-neutral-900/95 p-3.5 shadow-2xl backdrop-blur-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-indigo-400" />
                Musik Latar Flipbook
              </span>
              <button type="button" onClick={() => setShowMusicMenu(false)} className="text-white/60 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {AMBIENT_TRACKS.map((tr) => {
                const active = trackId === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => handleSelectTrack(tr.id)}
                    className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-indigo-400 bg-indigo-500/25 text-white'
                        : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold">{tr.label}</div>
                      <div className="text-[10px] text-white/60">{tr.subtitle}</div>
                    </div>
                    {active && <span className="text-[10px] font-semibold text-indigo-300">Aktif</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  const next = !isMuted;
                  setIsMuted(next);
                  ambientMusic.setMuted(next);
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(musicVolume * 100)}
                onChange={(e) => {
                  const vol = Number(e.target.value) / 100;
                  setMusicVolume(vol);
                  ambientMusic.setVolume(vol);
                }}
                className="flex-1 accent-indigo-400"
              />
              <span className="text-[11px] font-mono w-8 text-right text-white/70">
                {Math.round(musicVolume * 100)}%
              </span>
            </div>
          </div>
        )}

        {/* Floating Drawer: Thumbnails */}
        {showThumbnails && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl border border-white/15 bg-neutral-900/95 p-3 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold">Daftar Halaman</span>
              <button type="button" onClick={() => setShowThumbnails(false)} className="text-white/60 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {spreads.map((sp, idx) => {
                const firstPhoto = sp.find((p) => p.kind === 'photo');
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      goToSpread(idx, idx > safeSpreadIdx ? 'next' : 'prev');
                      setShowThumbnails(false);
                    }}
                    className={`relative h-16 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                      idx === safeSpreadIdx ? 'border-indigo-400 scale-105' : 'border-white/15 opacity-75 hover:opacity-100'
                    }`}
                  >
                    {firstPhoto && firstPhoto.kind === 'photo' ? (
                      <img
                        src={firstPhoto.photo.thumbUrl || firstPhoto.photo.url}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className={`h-full w-full bg-gradient-to-br ${theme.coverBg} flex items-center justify-center text-[9px] font-semibold`}>
                        {idx === 0 ? 'Sampul' : 'Akhir'}
                      </div>
                    )}
                    <span className="absolute bottom-0 inset-x-0 bg-black/65 text-[9px] text-center py-0.5">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* FlipHTML5-style Compact Bottom Dock */}
      <div className="flex items-center justify-center gap-1 sm:gap-2 px-3 py-2 bg-black/40 backdrop-blur-xl border-t border-white/10 pb-safe">
        <button
          type="button"
          title="Daftar halaman"
          onClick={() => {
            setShowThemes(false);
            setShowMusicMenu(false);
            setShowThumbnails((v) => !v);
          }}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${showThumbnails ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-white/85'}`}
        >
          <Grid2X2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Tema buku"
          onClick={() => {
            setShowThumbnails(false);
            setShowMusicMenu(false);
            setShowThemes((v) => !v);
          }}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${showThemes ? 'bg-indigo-600 text-white' : 'hover:bg-white/10 text-white/85'}`}
        >
          <Palette className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Musik latar"
          onClick={() => {
            setShowThumbnails(false);
            setShowThemes(false);
            setShowMusicMenu((v) => !v);
          }}
          className={`inline-flex h-10 items-center justify-center gap-1 rounded-xl px-2.5 text-xs font-medium transition-colors ${
            showMusicMenu || trackId !== 'off'
              ? 'bg-indigo-600 text-white'
              : 'hover:bg-white/10 text-white/85'
          }`}
        >
          <Music className="w-4 h-4" />
          <span className="hidden sm:inline">{trackId === 'off' ? 'Musik' : activeTrack?.label}</span>
        </button>

        <div className="h-5 w-px bg-white/15 mx-0.5" />

        <button
          type="button"
          title={isAutoplay ? 'Hentikan otomatis' : 'Putar otomatis'}
          onClick={handleToggleAutoplay}
          className={`inline-flex h-10 items-center justify-center gap-1 rounded-xl px-2.5 text-xs font-medium transition-colors ${
            isAutoplay ? 'bg-emerald-600 text-white' : 'hover:bg-white/10 text-white/85'
          }`}
        >
          {isAutoplay ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          <span className="hidden sm:inline">{isAutoplay ? 'Jeda' : 'Putar'}</span>
        </button>

        <button
          type="button"
          title="Perkecil"
          onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.15).toFixed(2))))}
          className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-xl hover:bg-white/10 text-white/85"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="hidden md:inline-block text-[11px] font-mono text-white/70 w-10 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          title="Perbesar"
          onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
          className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-xl hover:bg-white/10 text-white/85"
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Layar penuh"
          onClick={handleToggleFullscreen}
          className="rounded-xl p-2 hover:bg-white/10 text-white/85 hidden sm:inline-flex"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
