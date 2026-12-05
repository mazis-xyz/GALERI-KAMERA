import {
  BookOpen,
  CheckSquare,
  Download,
  FolderInput,
  LayoutGrid,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AlbumItem } from '../types/gallery';

interface BatchActionBarProps {
  selectedCount: number;
  totalCount: number;
  allAlbums: AlbumItem[];
  isDownloadingZip: boolean;
  zipProgress: { done: number; total: number } | null;
  canEditPhotos?: boolean;
  canDownload?: boolean;
  canMove?: boolean;
  canDelete?: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onOpenCollage: () => void;
  onOpenFlipbook: () => void;
  onDownloadZip: () => void;
  onBatchMove: (targetAlbumId: string | null) => Promise<void>;
  onBatchDelete: () => Promise<void>;
}

export function BatchActionBar({
  selectedCount,
  totalCount,
  allAlbums,
  isDownloadingZip,
  zipProgress,
  canEditPhotos = false,
  canDownload = false,
  canMove = false,
  canDelete = false,
  onSelectAll,
  onClearSelection,
  onOpenCollage,
  onOpenFlipbook,
  onDownloadZip,
  onBatchMove,
  onBatchDelete,
}: BatchActionBarProps) {
  const [showMoveMenu, setShowMoveMenu] = useState(false);
  const [albumQuery, setAlbumQuery] = useState('');
  const [busyAction, setBusyAction] = useState<'move' | 'delete' | null>(null);

  const filteredAlbums = useMemo(() => {
    const q = albumQuery.trim().toLowerCase();
    if (!q) return allAlbums;
    return allAlbums.filter((a) => a.name.toLowerCase().includes(q));
  }, [allAlbums, albumQuery]);

  if (selectedCount === 0) return null;

  const handleMove = async (targetAlbumId: string | null) => {
    setBusyAction('move');
    try {
      await onBatchMove(targetAlbumId);
      setShowMoveMenu(false);
      setAlbumQuery('');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    setBusyAction('delete');
    try {
      setShowMoveMenu(false);
      await onBatchDelete();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-6 z-40 mx-auto max-w-3xl">
      {/* Move Album Popover */}
      {showMoveMenu && (
        <div className="mb-2 rounded-2xl border border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-3 shadow-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
              Pindahkan {selectedCount} foto ke album:
            </span>
            <button
              type="button"
              onClick={() => setShowMoveMenu(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={albumQuery}
              onChange={(e) => setAlbumQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredAlbums.length > 0 && busyAction !== 'move') {
                  e.preventDefault();
                  void handleMove(filteredAlbums[0].id);
                }
              }}
              placeholder="Ketik nama album lalu tekan Enter..."
              className="w-full h-9 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 pl-8 pr-3 text-xs text-stone-800 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {!albumQuery.trim() && (
              <button
                type="button"
                disabled={busyAction === 'move'}
                onClick={() => handleMove(null)}
                className="flex min-h-[40px] items-center justify-between rounded-xl border border-stone-200 dark:border-neutral-800 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:border-indigo-300 transition-colors"
              >
                <span>Galeri Utama (Tanpa Album)</span>
              </button>
            )}
            {filteredAlbums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                disabled={busyAction === 'move'}
                onClick={() => handleMove(alb.id)}
                className="flex min-h-[40px] items-center justify-between rounded-xl border border-stone-200 dark:border-neutral-800 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:border-indigo-300 transition-colors text-left"
              >
                <span className="truncate">{alb.name}</span>
                <span className="text-[10px] text-stone-400 ml-2 shrink-0">{alb.photoCount}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Floating Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200/90 dark:border-neutral-700/80 bg-white/95 dark:bg-neutral-900/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClearSelection}
            title="Batal pilih"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <span className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100">
            {selectedCount} dipilih
          </span>
          {selectedCount < totalCount && (
            <button
              type="button"
              onClick={onSelectAll}
              className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Semua
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {canEditPhotos && (
            <button
              type="button"
              onClick={onOpenCollage}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-pink-600 px-3 text-xs font-semibold text-white hover:bg-pink-700 transition-colors whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kolase</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFlipbook}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Flipbook</span>
          </button>
          {canDownload && (
            <button
              type="button"
              disabled={isDownloadingZip}
              onClick={onDownloadZip}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 px-3 text-xs font-medium text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isDownloadingZip ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{zipProgress ? `${zipProgress.done}/${zipProgress.total}` : 'ZIP...'}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>ZIP</span>
                </>
              )}
            </button>
          )}
          {canMove && (
            <button
              type="button"
              onClick={() => setShowMoveMenu((v) => !v)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showMoveMenu
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                  : 'border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-800 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-700'
              }`}
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pindah</span>
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busyAction === 'delete'}
              onClick={handleDelete}
              aria-label="Hapus foto terpilih"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Hapus</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
