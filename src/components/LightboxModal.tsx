import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  Heart,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Repeat,
  Shuffle,
  SlidersHorizontal,
  Timer,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatFileSize } from '../lib/mediaUtils';
import { useBodyScrollLock, useIsMobileViewport } from '../lib/scrollLock';
import type { PhotoItem } from '../types/gallery';

const LIGHTBOX_AUTO_PREFS_KEY = 'gk_lightbox_auto_prefs';
const LIGHTBOX_SPEED_OPTIONS = [
  { label: '2d', desc: 'Cepat', ms: 2000 },
  { label: '4d', desc: 'Normal', ms: 4000 },
  { label: '6d', desc: 'Santai', ms: 6000 },
  { label: '10d', desc: 'Lambat', ms: 10000 },
] as const;

function loadLightboxAutoPrefs(): { intervalMs: number; loop: boolean; shuffle: boolean } {
  try {
    const raw = window.localStorage.getItem(LIGHTBOX_AUTO_PREFS_KEY);
    if (!raw) return { intervalMs: 4000, loop: true, shuffle: false };
    const parsed = JSON.parse(raw) as Partial<{ intervalMs: number; loop: boolean; shuffle: boolean }>;
    const validMs = LIGHTBOX_SPEED_OPTIONS.some((o) => o.ms === parsed.intervalMs)
      ? (parsed.intervalMs as number)
      : 4000;
    return {
      intervalMs: validMs,
      loop: typeof parsed.loop === 'boolean' ? parsed.loop : true,
      shuffle: typeof parsed.shuffle === 'boolean' ? parsed.shuffle : false,
    };
  } catch {
    return { intervalMs: 4000, loop: true, shuffle: false };
  }
}

interface LightboxModalProps {
  photos: PhotoItem[];
  currentIndex: number | null;
  initialAutoplay?: boolean;
  isAdmin: boolean;
  canEditPhotos?: boolean;
  canDownload?: boolean;
  canDelete?: boolean;
  canModifyPhoto?: (photo: PhotoItem) => boolean;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onToggleFavorite: (photo: PhotoItem) => void;
  onEditPhoto: (photo: PhotoItem) => void;
  onEditMeta?: (photo: PhotoItem) => void;
  onDeletePhoto?: (photo: PhotoItem) => void;
}

export function LightboxModal({
  photos,
  currentIndex,
  initialAutoplay = false,
  isAdmin,
  canEditPhotos = false,
  canDownload = false,
  canDelete = false,
  canModifyPhoto,
  onClose,
  onChangeIndex,
  onToggleFavorite,
  onEditPhoto,
  onEditMeta,
  onDeletePhoto,
}: LightboxModalProps) {
  const initialAutoPrefs = useMemo(() => loadLightboxAutoPrefs(), []);
  const [infoOpen, setInfoOpen] = useState(false);
  const [slideshowPlaying, setSlideshowPlaying] = useState(false);
  const [slideshowIntervalMs, setSlideshowIntervalMs] = useState<number>(initialAutoPrefs.intervalMs);
  const [isLooping, setIsLooping] = useState<boolean>(initialAutoPrefs.loop);
  const [isShuffle, setIsShuffle] = useState<boolean>(initialAutoPrefs.shuffle);
  const [autoMenuOpen, setAutoMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const visitedIndicesRef = useRef<Set<number>>(new Set());

  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    lastTapAt: number;
    pinchStartDist: number | null;
    pinchStartScale: number;
    panStartX: number;
    panStartY: number;
    isPinching: boolean;
  }>({
    startX: 0,
    startY: 0,
    lastTapAt: 0,
    pinchStartDist: null,
    pinchStartScale: 1,
    panStartX: 0,
    panStartY: 0,
    isPinching: false,
  });

  const isMobile = useIsMobileViewport(767);
  const isOpen = currentIndex !== null && photos[currentIndex] !== undefined;
  const photo = isOpen ? photos[currentIndex!] : null;

  useBodyScrollLock(isOpen);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        LIGHTBOX_AUTO_PREFS_KEY,
        JSON.stringify({ intervalMs: slideshowIntervalMs, loop: isLooping, shuffle: isShuffle })
      );
    } catch {
      // Ignore storage errors in private mode
    }
  }, [slideshowIntervalMs, isLooping, isShuffle]);

  useEffect(() => {
    if (!isOpen) {
      setSlideshowPlaying(false);
      setInfoOpen(false);
      setAutoMenuOpen(false);
      setZoomScale(1);
      setPanOffset({ x: 0, y: 0 });
      visitedIndicesRef.current.clear();
    } else if (initialAutoplay && photos.length > 1) {
      visitedIndicesRef.current.clear();
      setSlideshowPlaying(true);
    }
  }, [isOpen, initialAutoplay, photos.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isOpen]);

  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
  }, [currentIndex, isMobile]);

  const handleToggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  const advanceSlide = useCallback(() => {
    if (currentIndex === null || photos.length <= 1) {
      setSlideshowPlaying(false);
      return;
    }
    if (isShuffle) {
      visitedIndicesRef.current.add(currentIndex);
      let candidates: number[] = [];
      for (let i = 0; i < photos.length; i++) {
        if (!visitedIndicesRef.current.has(i)) {
          candidates.push(i);
        }
      }
      if (candidates.length === 0) {
        if (!isLooping) {
          setSlideshowPlaying(false);
          return;
        }
        visitedIndicesRef.current.clear();
        visitedIndicesRef.current.add(currentIndex);
        candidates = Array.from({ length: photos.length }, (_, i) => i).filter((i) => i !== currentIndex);
      }
      const nextIdx = candidates[Math.floor(Math.random() * candidates.length)];
      onChangeIndex(nextIdx);
      return;
    }

    if (currentIndex + 1 < photos.length) {
      onChangeIndex(currentIndex + 1);
    } else if (isLooping) {
      onChangeIndex(0);
    } else {
      setSlideshowPlaying(false);
    }
  }, [currentIndex, photos.length, isShuffle, isLooping, onChangeIndex]);

  const handleToggleSlideshow = useCallback(() => {
    if (photos.length <= 1 || currentIndex === null) return;
    setSlideshowPlaying((prev) => {
      if (!prev) {
        if (zoomScale > 1) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        }
        visitedIndicesRef.current.clear();
        if (!isLooping && !isShuffle && currentIndex >= photos.length - 1) {
          onChangeIndex(0);
        }
      }
      return !prev;
    });
  }, [photos.length, currentIndex, zoomScale, isLooping, isShuffle, onChangeIndex]);

  useEffect(() => {
    if (!isOpen || currentIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      // Do not hijack shortcuts if a higher-stacked modal (e.g. PhotoEditor or EditMeta) is open
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs.length > 1) return;

      if (e.key === 'Escape') {
        if (autoMenuOpen) {
          setAutoMenuOpen(false);
          return;
        }
        if (!document.fullscreenElement) {
          onClose();
        }
        return;
      }
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        setSlideshowPlaying(false);
        onChangeIndex(currentIndex - 1);
      }
      if (e.key === 'ArrowRight' && currentIndex < photos.length - 1) {
        setSlideshowPlaying(false);
        onChangeIndex(currentIndex + 1);
      }
      if (e.key === 'i' || e.key === 'I') {
        setInfoOpen((v) => !v);
      }
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleToggleFullscreen();
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        handleToggleSlideshow();
      }
      if (
        e.key === ' ' &&
        target?.tagName !== 'BUTTON' &&
        target?.tagName !== 'A' &&
        target?.tagName !== 'VIDEO'
      ) {
        e.preventDefault();
        handleToggleSlideshow();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    currentIndex,
    photos.length,
    autoMenuOpen,
    onChangeIndex,
    onClose,
    handleToggleFullscreen,
    handleToggleSlideshow,
  ]);

  // Auto-slideshow timeout (resets cleanly on each slide / speed change; videos advance via onEnded)
  useEffect(() => {
    if (!isOpen || !slideshowPlaying || currentIndex === null || !photo) return;
    if (photo.mediaType === 'video' || zoomScale > 1) return;
    if (photos.length <= 1) return;

    const timer = window.setTimeout(() => {
      advanceSlide();
    }, slideshowIntervalMs);
    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    slideshowPlaying,
    currentIndex,
    photo,
    photos.length,
    zoomScale,
    slideshowIntervalMs,
    advanceSlide,
  ]);

  if (!isOpen || !photo || currentIndex === null) return null;

  const formattedDate = new Date(photo.takenAt || photo.createdAt).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const isVideo = photo.mediaType === 'video';
  const canManageCurrent = Boolean(canEditPhotos && (isAdmin || canModifyPhoto?.(photo)));
  const canDeleteCurrent = Boolean(isAdmin && canDelete && onDeletePhoto);
  const canDownloadCurrent = Boolean(canDownload && photo.downloadUrl);
  const ext = isVideo ? 'mp4' : 'jpg';
  const exif = photo.exif;
  const cameraName = [exif?.make, exif?.model].filter(Boolean).join(' ').trim();
  const exposureLabel = [
    exif?.focalLength ? `${exif.focalLength}mm` : null,
    exif?.fNumber ? `f/${exif.fNumber}` : null,
    exif?.exposureTime
      ? String(exif.exposureTime).endsWith('s')
        ? String(exif.exposureTime)
        : `${exif.exposureTime}s`
      : null,
    exif?.iso ? `ISO ${exif.iso}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const getTouchDistance = (t1: React.Touch, t2: React.Touch) =>
    Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVideo) return;
    const state = touchStateRef.current;
    if (e.touches.length === 2) {
      state.isPinching = true;
      state.pinchStartDist = getTouchDistance(e.touches[0], e.touches[1]);
      state.pinchStartScale = zoomScale;
      return;
    }
    if (e.touches.length === 1) {
      state.isPinching = false;
      state.startX = e.touches[0].clientX;
      state.startY = e.touches[0].clientY;
      state.panStartX = panOffset.x;
      state.panStartY = panOffset.y;

      const now = Date.now();
      if (now - state.lastTapAt < 280) {
        if (zoomScale > 1.05) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else {
          setZoomScale(2.2);
          setSlideshowPlaying(false);
        }
        state.lastTapAt = 0;
      } else {
        state.lastTapAt = now;
      }
    }
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVideo) return;
    const state = touchStateRef.current;
    if (e.touches.length === 2 && state.pinchStartDist) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const nextScale = Math.max(1, Math.min(3, Number(((dist / state.pinchStartDist) * state.pinchStartScale).toFixed(2))));
      setZoomScale(nextScale);
      if (nextScale <= 1.02) {
        setPanOffset({ x: 0, y: 0 });
      }
      return;
    }
    if (e.touches.length === 1 && zoomScale > 1.05 && !state.isPinching) {
      const dx = e.touches[0].clientX - state.startX;
      const dy = e.touches[0].clientY - state.startY;
      setPanOffset({
        x: Math.max(-180, Math.min(180, state.panStartX + dx)),
        y: Math.max(-180, Math.min(180, state.panStartY + dy)),
      });
    }
  };

  const handleStageTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVideo) return;
    const state = touchStateRef.current;
    if (state.isPinching) {
      if (e.touches.length < 2) {
        state.pinchStartDist = null;
        state.isPinching = false;
      }
      return;
    }
    if (zoomScale <= 1.05 && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - state.startX;
      const dy = e.changedTouches[0].clientY - state.startY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0 && currentIndex < photos.length - 1) {
          setSlideshowPlaying(false);
          onChangeIndex(currentIndex + 1);
        } else if (dx > 0 && currentIndex > 0) {
          setSlideshowPlaying(false);
          onChangeIndex(currentIndex - 1);
        }
      }
    }
  };

  const activeSpeed =
    LIGHTBOX_SPEED_OPTIONS.find((s) => s.ms === slideshowIntervalMs) ?? LIGHTBOX_SPEED_OPTIONS[1];
  const isCountdownActive = slideshowPlaying && !isVideo && zoomScale <= 1 && photos.length > 1;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${photo.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-neutral-950/95 text-white backdrop-blur-md"
    >
      {/* Top Toolbar */}
      <div className="pt-safe border-b border-white/10 bg-neutral-950/70">
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 sm:py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm sm:text-base font-semibold">{photo.title}</h2>
            <p className="text-[11px] text-white/65 truncate">
              {currentIndex + 1} / {photos.length} · {photo.albumName || 'Galeri Utama'} · {formattedDate}
              {slideshowPlaying &&
                (isVideo
                  ? ' · Auto (Lanjut setelah video)'
                  : zoomScale > 1
                    ? ' · Auto (Dijeda saat zoom)'
                    : ` · Auto ${activeSpeed.label}${isShuffle ? ' · Acak' : ''}${isLooping ? ' ↻' : ''}`)}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isVideo && (
              <button
                type="button"
                aria-label={zoomScale > 1 ? 'Reset Zoom' : 'Perbesar Foto'}
                title={zoomScale > 1 ? 'Reset Zoom' : 'Perbesar Foto'}
                onClick={() => {
                  if (zoomScale > 1) {
                    setZoomScale(1);
                    setPanOffset({ x: 0, y: 0 });
                  } else {
                    setZoomScale(2);
                  }
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                {zoomScale > 1 ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              </button>
            )}
            {canEditPhotos && !isVideo && (
              <button
                type="button"
                onClick={() => {
                  setSlideshowPlaying(false);
                  onEditPhoto(photo);
                }}
                className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 text-xs font-semibold text-white transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Edit Foto</span>
              </button>
            )}
            {canManageCurrent && onEditMeta && (
              <button
                type="button"
                title="Edit judul, tanggal, album & sampul"
                onClick={() => {
                  setSlideshowPlaying(false);
                  onEditMeta(photo);
                }}
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  title={slideshowPlaying ? 'Jeda Auto Mode (Space / P)' : 'Putar Auto Mode Slideshow (Space / P)'}
                  onClick={handleToggleSlideshow}
                  className={`hidden sm:inline-flex h-9 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                    slideshowPlaying
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {slideshowPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{slideshowPlaying ? 'Jeda' : 'Auto'}</span>
                </button>
                <button
                  type="button"
                  title="Pengaturan Auto Mode (kecepatan, ulangi, acak)"
                  onClick={() => setAutoMenuOpen((v) => !v)}
                  className={`hidden sm:inline-flex h-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                    autoMenuOpen
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-white/85'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span className="font-mono text-[11px]">{activeSpeed.label}</span>
                </button>
              </>
            )}
            <button
              type="button"
              title={isFullscreen ? 'Keluar Layar Penuh (F)' : 'Layar Penuh (F)'}
              onClick={handleToggleFullscreen}
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              title="Info & EXIF (I)"
              onClick={() => setInfoOpen((v) => !v)}
              className={`inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-lg transition-colors ${
                infoOpen ? 'bg-indigo-500 text-white' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              title={photo.isFavorite ? 'Hapus favorit' : 'Tambah favorit'}
              onClick={() => onToggleFavorite(photo)}
              className={`hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                photo.isFavorite
                  ? 'bg-rose-500 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${photo.isFavorite ? 'fill-current' : ''}`} />
            </button>
            {canDownloadCurrent && (
              <a
                href={photo.downloadUrl}
                download={`${photo.title.replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`}
                title="Unduh"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <Download className="w-4 h-4" />
              </a>
            )}
            {canDownload && photo.driveWebUrl && (
              <a
                href={photo.driveWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka di Google Drive"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 transition-colors"
              >
                <Cloud className="w-4 h-4" />
              </a>
            )}
            {canDeleteCurrent && onDeletePhoto && (
              <button
                type="button"
                title="Hapus"
                onClick={() => {
                  setSlideshowPlaying(false);
                  onDeletePhoto(photo);
                }}
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-rose-600 text-white transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              title="Tutup"
              onClick={onClose}
              className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {isCountdownActive && (
          <div className="h-[3px] w-full bg-white/10 overflow-hidden">
            <div
              key={`${currentIndex}-${slideshowIntervalMs}`}
              className="auto-progress-bar h-full w-full bg-emerald-400"
              style={{ animationDuration: `${slideshowIntervalMs}ms` }}
            />
          </div>
        )}
      </div>

      {/* Main Stage + Optional Info Drawer */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <div
          onTouchStart={handleStageTouchStart}
          onTouchMove={handleStageTouchMove}
          onTouchEnd={handleStageTouchEnd}
          className="relative flex flex-1 items-center justify-center overflow-hidden p-2 sm:p-8 touch-pan-y"
        >
          {currentIndex > 0 && (
            <button
              type="button"
              aria-label="Sebelumnya"
              onClick={(e) => {
                e.stopPropagation();
                setSlideshowPlaying(false);
                onChangeIndex(currentIndex - 1);
              }}
              className="hidden sm:flex absolute left-5 z-10 h-10 w-10 items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {isVideo ? (
            <video
              key={photo.id}
              src={photo.url}
              controls
              controlsList={canDownload ? undefined : 'nodownload'}
              disablePictureInPicture={!canDownload}
              onContextMenu={(e) => {
                if (!canDownload) e.preventDefault();
              }}
              onEnded={() => {
                if (slideshowPlaying) {
                  advanceSlide();
                }
              }}
              playsInline
              autoPlay
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full rounded-lg shadow-2xl bg-black"
            />
          ) : (
            <img
              src={photo.url}
              alt={photo.title}
              draggable={false}
              onContextMenu={(e) => {
                if (!canDownload) e.preventDefault();
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomScale})`,
                transition: zoomScale === 1 ? 'transform 180ms ease-out' : 'none',
              }}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl select-none"
            />
          )}

          {currentIndex < photos.length - 1 && (
            <button
              type="button"
              aria-label="Berikutnya"
              onClick={(e) => {
                e.stopPropagation();
                setSlideshowPlaying(false);
                onChangeIndex(currentIndex + 1);
              }}
              className="hidden sm:flex absolute right-5 z-10 h-10 w-10 items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {/* Floating Popover: Auto Mode Settings */}
          {autoMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-3 sm:bottom-auto sm:top-3 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-4 z-30 w-[calc(100%-1.5rem)] max-w-xs rounded-2xl border border-white/15 bg-neutral-900/95 p-3.5 shadow-2xl backdrop-blur-xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-emerald-400" />
                  Pengaturan Auto Slideshow
                </span>
                <button
                  type="button"
                  onClick={() => setAutoMenuOpen(false)}
                  className="text-white/60 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-white/60">Durasi Per Foto</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {LIGHTBOX_SPEED_OPTIONS.map((opt) => {
                    const selected = slideshowIntervalMs === opt.ms;
                    return (
                      <button
                        key={opt.ms}
                        type="button"
                        onClick={() => setSlideshowIntervalMs(opt.ms)}
                        className={`rounded-xl border py-2 px-1 text-center transition-colors ${
                          selected
                            ? 'border-emerald-400 bg-emerald-500/25 text-white'
                            : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[10px] text-white/60">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setIsLooping((v) => !v)}
                  className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                    isLooping
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Repeat className="w-3.5 h-3.5 text-emerald-400" />
                    Ulangi Terus (Loop)
                  </span>
                  <span className={`text-[10px] font-semibold ${isLooping ? 'text-emerald-300' : 'text-white/50'}`}>
                    {isLooping ? 'Aktif' : 'Mati'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    visitedIndicesRef.current.clear();
                    setIsShuffle((v) => !v);
                  }}
                  className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                    isShuffle
                      ? 'border-indigo-400/70 bg-indigo-500/20 text-white'
                      : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Shuffle className="w-3.5 h-3.5 text-indigo-400" />
                    Urutan Acak (Shuffle)
                  </span>
                  <span className={`text-[10px] font-semibold ${isShuffle ? 'text-indigo-300' : 'text-white/50'}`}>
                    {isShuffle ? 'Aktif' : 'Mati'}
                  </span>
                </button>
              </div>

              <p className="text-[10px] text-white/50 text-center">
                Video akan otomatis lanjut saat selesai. Tekan{' '}
                <span className="font-mono text-white/75">Space</span> /{' '}
                <span className="font-mono text-white/75">P</span> untuk mulai/jeda.
              </p>
            </div>
          )}
        </div>

        {infoOpen && (
          <aside
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 sm:static sm:w-80 max-h-[64dvh] sm:max-h-none z-30 rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-white/15 bg-neutral-900/95 p-4 pb-safe overflow-y-auto space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-white">Detail & Info EXIF</span>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl bg-white/5 p-3">
              <div className="flex justify-between gap-2">
                <span className="text-white/55">Tipe</span>
                <span className="font-medium text-white">
                  {isVideo ? 'Video' : 'Foto'} {photo.mimeType ? `(${photo.mimeType})` : ''}
                </span>
              </div>
              {photo.width > 0 && photo.height > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-white/55">Resolusi</span>
                  <span className="font-medium text-white">
                    {photo.width} × {photo.height} px
                  </span>
                </div>
              )}
              {photo.fileSize > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-white/55">Ukuran</span>
                  <span className="font-medium text-white">{formatFileSize(photo.fileSize)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-white/55">Tanggal</span>
                <span className="font-medium text-white">{formattedDate}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-white/55">Album</span>
                <span className="font-medium text-white truncate">{photo.albumName || 'Galeri Utama'}</span>
              </div>
              {photo.uploadedByName && (
                <div className="flex justify-between gap-2">
                  <span className="text-white/55">Diunggah oleh</span>
                  <span className="font-medium text-white truncate">{photo.uploadedByName}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-white/55">Google Drive</span>
                <span className={photo.driveFileId ? 'text-emerald-400 font-medium' : 'text-white/55'}>
                  {photo.driveFileId ? 'Tersinkronisasi' : 'Belum di Drive'}
                </span>
              </div>
            </div>

            {(cameraName || exposureLabel || exif?.dateTimeOriginal) && (
              <div className="space-y-2 rounded-xl bg-white/5 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-white/90">
                  <Camera className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Metadata Kamera (EXIF)</span>
                </div>
                {cameraName && <p className="text-white font-medium">{cameraName}</p>}
                {exposureLabel && <p className="text-white/75 font-mono text-[11px]">{exposureLabel}</p>}
                {exif?.dateTimeOriginal && (
                  <p className="text-white/60 text-[11px]">
                    Diambil: {new Date(exif.dateTimeOriginal).toLocaleString('id-ID')}
                  </p>
                )}
              </div>
            )}

            {photo.caption && (
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-white/55 mb-1">Keterangan</div>
                <p className="text-white/90 leading-relaxed">{photo.caption}</p>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Caption footer (Desktop or when caption exists) */}
      {photo.caption && (
        <div
          className="border-t border-white/10 bg-black/50 px-4 py-2 text-center text-xs sm:text-sm text-white/85"
          onClick={(e) => e.stopPropagation()}
        >
          {photo.caption}
        </div>
      )}

      {/* Mobile Thumb-Friendly Action Bar */}
      <div
        className="sm:hidden border-t border-white/10 bg-neutral-950/90 px-2 py-2 pb-safe flex items-center justify-around gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        {canEditPhotos && !isVideo && (
          <button
            type="button"
            onClick={() => {
              setSlideshowPlaying(false);
              onEditPhoto(photo);
            }}
            aria-label="Edit Foto"
            className="inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl bg-indigo-600/90 px-3 text-[10px] font-semibold text-white"
          >
            <SlidersHorizontal className="w-4 h-4 mb-0.5" />
            <span>Edit</span>
          </button>
        )}
        {canManageCurrent && onEditMeta && (
          <button
            type="button"
            onClick={() => {
              setSlideshowPlaying(false);
              onEditMeta(photo);
            }}
            aria-label="Ubah Info"
            className="inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl bg-white/10 px-2.5 text-[10px] font-medium text-white"
          >
            <Pencil className="w-4 h-4 mb-0.5" />
            <span>Info</span>
          </button>
        )}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={handleToggleSlideshow}
              aria-label="Auto Mode Slideshow"
              className={`inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl px-2.5 text-[10px] font-medium ${
                slideshowPlaying ? 'bg-emerald-600 text-white' : 'bg-white/10 text-white'
              }`}
            >
              {slideshowPlaying ? <Pause className="w-4 h-4 mb-0.5" /> : <Play className="w-4 h-4 mb-0.5" />}
              <span>{slideshowPlaying ? 'Jeda' : 'Auto'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAutoMenuOpen((v) => !v)}
              aria-label="Pengaturan Auto Mode"
              className={`inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl px-2 text-[10px] font-medium ${
                autoMenuOpen ? 'bg-emerald-600 text-white' : 'bg-white/10 text-white'
              }`}
            >
              <Timer className="w-4 h-4 mb-0.5" />
              <span className="font-mono">{activeSpeed.label}</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => onToggleFavorite(photo)}
          aria-label="Favorit"
          className={`inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl px-2.5 text-[10px] font-medium ${
            photo.isFavorite ? 'bg-rose-500 text-white' : 'bg-white/10 text-white'
          }`}
        >
          <Heart className={`w-4 h-4 mb-0.5 ${photo.isFavorite ? 'fill-current' : ''}`} />
          <span>Favorit</span>
        </button>
        {canDownloadCurrent && (
          <a
            href={photo.downloadUrl}
            download={`${photo.title.replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`}
            aria-label="Unduh"
            className="inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl bg-white/10 px-2.5 text-[10px] font-medium text-white"
          >
            <Download className="w-4 h-4 mb-0.5" />
            <span>Unduh</span>
          </a>
        )}
        {canDownload && photo.driveWebUrl && (
          <a
            href={photo.driveWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Google Drive"
            className="inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl bg-emerald-500/20 px-2.5 text-[10px] font-medium text-emerald-300"
          >
            <Cloud className="w-4 h-4 mb-0.5" />
            <span>Drive</span>
          </a>
        )}
        {canDeleteCurrent && onDeletePhoto && (
          <button
            type="button"
            onClick={() => {
              setSlideshowPlaying(false);
              onDeletePhoto(photo);
            }}
            aria-label="Hapus"
            className="inline-flex h-11 min-w-[44px] flex-col items-center justify-center rounded-xl bg-white/10 hover:bg-rose-600 px-2.5 text-[10px] font-medium text-rose-300"
          >
            <Trash2 className="w-4 h-4 mb-0.5" />
            <span>Hapus</span>
          </button>
        )}
      </div>
    </div>
  );
}
