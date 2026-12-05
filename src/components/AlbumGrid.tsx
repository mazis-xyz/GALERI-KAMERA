import { Folder, FolderLock, Image as ImageIcon, LockOpen, Pencil, Trash2 } from 'lucide-react';
import type { AlbumItem } from '../types/gallery';

interface AlbumGridProps {
  albums: AlbumItem[];
  isAdmin: boolean;
  heading?: string;
  onOpenAlbum: (album: AlbumItem) => void;
  onEditAlbum?: (album: AlbumItem) => void;
  onDeleteAlbum?: (album: AlbumItem) => void;
}

export function AlbumGrid({
  albums,
  isAdmin,
  heading,
  onOpenAlbum,
  onEditAlbum,
  onDeleteAlbum,
}: AlbumGridProps) {
  if (albums.length === 0) return null;

  return (
    <section className="mb-3.5 sm:mb-5">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-neutral-400">
          {heading || `Album (${albums.length})`}
        </h2>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-3">
        {albums.map((album) => {
          const locked = album.isPrivate && !album.isUnlocked;
          return (
            <div
              key={album.id}
              className="group relative flex flex-col overflow-hidden rounded-xl border border-stone-200/90 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xs hover:shadow-md hover:border-indigo-300 dark:hover:border-indigo-700/60 transition-all text-left"
            >
              <button
                type="button"
                onClick={() => onOpenAlbum(album)}
                aria-label={`Buka album ${album.name}`}
                className="flex flex-1 flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-stone-100 dark:bg-neutral-800">
                  {!locked && album.coverUrl ? (
                    <img
                      src={album.coverUrl}
                      alt={album.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-stone-100 to-stone-200/80 dark:from-neutral-800 dark:to-neutral-900 text-stone-400 dark:text-neutral-500">
                      {locked ? (
                        <>
                          <FolderLock className="w-7 h-7 text-amber-500" />
                          <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            Terkunci
                          </span>
                        </>
                      ) : (
                        <Folder className="w-7 h-7" />
                      )}
                    </div>
                  )}

                  {album.isPrivate && (
                    <span
                      className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                        locked
                          ? 'bg-amber-500/90 text-white'
                          : 'bg-emerald-600/85 text-white'
                      }`}
                    >
                      {locked ? <FolderLock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                      {locked ? 'Privat' : 'Terbuka'}
                    </span>
                  )}
                </div>

                <div className="p-2 sm:p-2.5 w-full">
                  <h3 className="font-semibold text-xs sm:text-sm text-stone-900 dark:text-stone-100 truncate">
                    {album.name}
                  </h3>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-neutral-400">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <ImageIcon className="w-3 h-3" />
                        {album.photoCount} foto
                      </span>
                      {album.childCount > 0 && (
                        <span className="shrink-0">· {album.childCount} sub</span>
                      )}
                    </div>
                    {album.createdByName && (
                      <span className="truncate text-[10px] text-stone-400 dark:text-neutral-500">
                        {album.createdByName}
                      </span>
                    )}
                  </div>
                </div>
              </button>

              {isAdmin && (onEditAlbum || onDeleteAlbum) && (
                <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  {onEditAlbum && (
                    <button
                      type="button"
                      aria-label={`Edit album ${album.name}`}
                      title="Edit info & privasi album"
                      onClick={() => onEditAlbum(album)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur-sm hover:bg-indigo-600 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onDeleteAlbum && (
                    <button
                      type="button"
                      aria-label={`Hapus album ${album.name}`}
                      title="Hapus album"
                      onClick={() => onDeleteAlbum(album)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur-sm hover:bg-rose-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
