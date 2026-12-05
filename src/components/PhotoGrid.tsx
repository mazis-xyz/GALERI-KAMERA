import { Calendar, Check, Cloud, Heart, Play, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import type { PhotoItem, ViewMode } from '../types/gallery';

interface PhotoGridProps {
  photos: PhotoItem[];
  viewMode: ViewMode;
  selectionMode: boolean;
  selectedIds: Set<string>;
  canEditPhotos?: boolean;
  canSelect?: boolean;
  onOpenPhoto: (photo: PhotoItem) => void;
  onEditPhoto: (photo: PhotoItem) => void;
  onToggleFavorite: (photo: PhotoItem) => void;
  onToggleSelect: (photoId: string) => void;
  onEnterSelectionWithPhoto: (photoId: string) => void;
  onSelectGroup?: (photoIds: string[]) => void;
}

interface TimelineGroup {
  key: string;
  label: string;
  shortLabel: string;
  photos: PhotoItem[];
}

const MONTH_FORMATTER = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });
const SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit' });
const DAY_FORMATTER = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function PhotoGrid({
  photos,
  viewMode,
  selectionMode,
  selectedIds,
  canEditPhotos = false,
  canSelect = false,
  onOpenPhoto,
  onEditPhoto,
  onToggleFavorite,
  onToggleSelect,
  onEnterSelectionWithPhoto,
  onSelectGroup,
}: PhotoGridProps) {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const timelineGroups = useMemo<TimelineGroup[]>(() => {
    if (viewMode !== 'timeline') return [];
    const map = new Map<string, TimelineGroup>();
    for (const photo of photos) {
      const dateObj = new Date(photo.takenAt || photo.createdAt);
      const valid = !Number.isNaN(dateObj.getTime());
      const key = valid
        ? `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`
        : 'lainnya';
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: valid ? capitalize(MONTH_FORMATTER.format(dateObj)) : 'Tanpa Tanggal',
          shortLabel: valid ? capitalize(SHORT_MONTH_FORMATTER.format(dateObj)) : 'Lainnya',
          photos: [],
        });
      }
      map.get(key)!.photos.push(photo);
    }
    return Array.from(map.values());
  }, [photos, viewMode]);

  const startLongPress = (photoId: string) => {
    if (!canSelect || selectionMode) return;
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      onEnterSelectionWithPhoto(photoId);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleCardClick = (photo: PhotoItem) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (selectionMode) {
      onToggleSelect(photo.id);
    } else {
      onOpenPhoto(photo);
    }
  };

  const renderPhotoCard = (photo: PhotoItem, compact: boolean) => {
    const isSelected = selectedIds.has(photo.id);
    const dateObj = new Date(photo.takenAt || photo.createdAt);
    const formattedDate = Number.isNaN(dateObj.getTime()) ? '' : DAY_FORMATTER.format(dateObj);

    return (
      <article
        key={photo.id}
        role="button"
        tabIndex={0}
        aria-label={`Buka ${photo.title}`}
        onClick={() => handleCardClick(photo)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick(photo);
          }
        }}
        onTouchStart={() => startLongPress(photo.id)}
        onTouchEnd={cancelLongPress}
        onTouchCancel={cancelLongPress}
        onTouchMove={cancelLongPress}
        onContextMenu={(e) => {
          if (!canSelect) {
            e.preventDefault();
            return;
          }
          if (!selectionMode) {
            e.preventDefault();
            onEnterSelectionWithPhoto(photo.id);
          }
        }}
        className={`group relative overflow-hidden rounded-xl bg-stone-200/70 dark:bg-neutral-900 transition-all cursor-pointer select-none ${
          isSelected
            ? 'ring-2 ring-indigo-600 dark:ring-indigo-400 ring-offset-2 ring-offset-stone-50 dark:ring-offset-neutral-950 scale-[0.98]'
            : 'hover:shadow-md'
        }`}
      >
        <div className={compact ? 'aspect-square w-full overflow-hidden relative' : 'aspect-[4/5] w-full overflow-hidden relative'}>
          <img
            src={photo.thumbUrl || photo.url}
            alt={photo.title}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          {photo.mediaType === 'video' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black/55 text-white backdrop-blur-sm border border-white/25 shadow-lg">
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </span>
            </div>
          )}
        </div>

        {/* Selection checkbox indicator */}
        {canSelect && (
          <button
            type="button"
            aria-label={isSelected ? 'Batal pilih foto' : 'Pilih foto'}
            onClick={(e) => {
              e.stopPropagation();
              if (!selectionMode) {
                onEnterSelectionWithPhoto(photo.id);
              } else {
                onToggleSelect(photo.id);
              }
            }}
            className={`absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-lg border transition-all ${
              isSelected
                ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm opacity-100'
                : selectionMode
                  ? 'bg-black/45 border-white/80 text-transparent opacity-100'
                  : 'bg-black/40 border-white/60 text-transparent opacity-0 group-hover:opacity-100'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
          </button>
        )}

        {/* Quick actions when not in selection mode */}
        {!selectionMode && (
          <div className="absolute top-2 right-2 flex items-center gap-1">
            {canEditPhotos && photo.mediaType !== 'video' && (
              <button
                type="button"
                aria-label={`Edit foto ${photo.title}`}
                title="Edit foto cepat"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditPhoto(photo);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/45 text-white backdrop-blur-sm opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-indigo-600 transition-all"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label={photo.isFavorite ? `Hapus ${photo.title} dari favorit` : `Tandai ${photo.title} sebagai favorit`}
              title={photo.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(photo);
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg backdrop-blur-sm transition-all ${
                photo.isFavorite
                  ? 'bg-rose-500 text-white opacity-100 shadow-xs'
                  : 'bg-black/45 text-white opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-rose-500'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${photo.isFavorite ? 'fill-current' : ''}`} />
            </button>
          </div>
        )}

        {/* Caption overlay */}
        {!compact && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-2.5 pt-8 text-white">
            <p className="truncate text-xs sm:text-sm font-medium leading-tight">{photo.title}</p>
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-white/80">
              <span className="truncate inline-flex items-center gap-1">
                {photo.driveFileId && (
                  <Cloud className="w-3 h-3 text-emerald-300 shrink-0" aria-label="Tersimpan di Google Drive" />
                )}
                <span className="truncate">{photo.albumName || 'Galeri Utama'}</span>
              </span>
              {formattedDate && <span className="shrink-0">{formattedDate}</span>}
            </div>
          </div>
        )}
      </article>
    );
  };

  if (photos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 dark:border-neutral-800 py-10 px-4 text-center">
        <p className="text-sm font-medium text-stone-700 dark:text-neutral-300">
          Belum ada foto di tampilan ini.
        </p>
        <p className="mt-1 text-xs text-stone-500 dark:text-neutral-400">
          Unggah foto baru atau buka album lain untuk mulai menjelajah kenangan.
        </p>
      </div>
    );
  }

  if (viewMode === 'timeline') {
    return (
      <div className="space-y-4 sm:space-y-5">
        {/* Quick jump month bar */}
        {timelineGroups.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 dark:text-neutral-400 shrink-0 mr-1">
              <Calendar className="w-3.5 h-3.5" />
              Lompat:
            </span>
            {timelineGroups.map((group) => (
              <button
                key={group.key}
                type="button"
                onClick={() => {
                  const el = document.getElementById(`timeline-${group.key}`);
                  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="shrink-0 rounded-md border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2.5 py-1 text-xs font-medium text-stone-700 dark:text-neutral-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
              >
                {group.shortLabel}
                <span className="ml-1 text-[10px] text-stone-400">({group.photos.length})</span>
              </button>
            ))}
          </div>
        )}

        {timelineGroups.map((group) => {
          const allInGroupSelected =
            selectionMode && group.photos.every((p) => selectedIds.has(p.id));
          return (
            <section
              key={group.key}
              id={`timeline-${group.key}`}
              className="scroll-mt-20 space-y-2.5"
            >
              <div className="sticky top-[3.35rem] sm:top-14 z-10 flex items-center justify-between gap-2 bg-stone-50/92 dark:bg-neutral-950/92 backdrop-blur-md py-2 border-b border-stone-200/80 dark:border-neutral-800/80">
                <div className="flex items-baseline gap-2">
                  <h3 className="font-editorial text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">
                    {group.label}
                  </h3>
                  <span className="text-xs text-stone-500 dark:text-neutral-400">
                    {group.photos.length} foto
                  </span>
                </div>
                {selectionMode && onSelectGroup && (
                  <button
                    type="button"
                    onClick={() => onSelectGroup(group.photos.map((p) => p.id))}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {allInGroupSelected ? 'Batal pilih bulan ini' : 'Pilih bulan ini'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-3">
                {group.photos.map((photo) => renderPhotoCard(photo, false))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={
        viewMode === 'compact'
          ? 'grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 gap-1.5 sm:gap-2'
          : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-3'
      }
    >
      {photos.map((photo) => renderPhotoCard(photo, viewMode === 'compact'))}
    </div>
  );
}
