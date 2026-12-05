import { BookOpen, FolderOpen, Heart, Images, LayoutGrid, Plus } from 'lucide-react';

interface MobileBottomNavProps {
  activeSection: 'gallery' | 'albums' | 'favorites';
  canContribute?: boolean;
  canEditPhotos?: boolean;
  onSelectGallery: () => void;
  onSelectAlbums: () => void;
  onSelectFavorites: () => void;
  onOpenUpload: () => void;
  onOpenFlipbook: () => void;
  onOpenCollage: () => void;
}

export function MobileBottomNav({
  activeSection,
  canContribute = false,
  canEditPhotos = false,
  onSelectGallery,
  onSelectAlbums,
  onSelectFavorites,
  onOpenUpload,
  onOpenFlipbook,
  onOpenCollage,
}: MobileBottomNavProps) {
  const colClass =
    canContribute && canEditPhotos
      ? 'grid-cols-6'
      : canContribute || canEditPhotos
        ? 'grid-cols-5'
        : 'grid-cols-4';

  return (
    <nav
      aria-label="Navigasi Mobile"
      className="fixed inset-x-0 bottom-0 z-30 md:hidden border-t border-stone-200/90 dark:border-neutral-800/90 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-xl pb-safe"
    >
      <div className={`grid ${colClass} h-14 items-center px-1`}>
        <button
          type="button"
          aria-current={activeSection === 'gallery' ? 'page' : undefined}
          onClick={onSelectGallery}
          className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            activeSection === 'gallery'
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-stone-500 dark:text-neutral-400'
          }`}
        >
          <Images className="w-[18px] h-[18px]" />
          <span className="truncate max-w-full px-0.5">Galeri Kamera</span>
        </button>

        <button
          type="button"
          aria-current={activeSection === 'albums' ? 'page' : undefined}
          onClick={onSelectAlbums}
          className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            activeSection === 'albums'
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-stone-500 dark:text-neutral-400'
          }`}
        >
          <FolderOpen className="w-[18px] h-[18px]" />
          <span className="truncate max-w-full px-0.5">Album</span>
        </button>

        {canContribute && (
          <button
            type="button"
            onClick={onOpenUpload}
            aria-label="Unggah Foto"
            className="flex h-full flex-col items-center justify-center"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-pink-500 text-white shadow-sm active:scale-95 transition-transform">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </span>
          </button>
        )}

        <button
          type="button"
          aria-current={activeSection === 'favorites' ? 'page' : undefined}
          onClick={onSelectFavorites}
          className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            activeSection === 'favorites'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-stone-500 dark:text-neutral-400'
          }`}
        >
          <Heart className="w-[18px] h-[18px]" />
          <span className="truncate max-w-full px-0.5">Favorit</span>
        </button>

        <button
          type="button"
          onClick={onOpenFlipbook}
          className="flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-stone-500 dark:text-neutral-400 active:text-indigo-600 transition-colors"
        >
          <BookOpen className="w-[18px] h-[18px]" />
          <span className="truncate max-w-full px-0.5">Flipbook</span>
        </button>

        {canEditPhotos && (
          <button
            type="button"
            onClick={onOpenCollage}
            className="flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-stone-500 dark:text-neutral-400 active:text-pink-600 transition-colors"
          >
            <LayoutGrid className="w-[18px] h-[18px]" />
            <span className="truncate max-w-full px-0.5">Kolase</span>
          </button>
        )}
      </div>
    </nav>
  );
}
