import { Folder, Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { type AuthContextHeaders, fetchTrash, purgeTrash, restoreFromTrash } from '../lib/api';
import { useBodyScrollLock, useEscapeKey } from '../lib/scrollLock';
import type { TrashSummary } from '../types/gallery';

interface TrashModalProps {
  isOpen: boolean;
  auth: AuthContextHeaders;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}

export function TrashModal({ isOpen, auth, onChanged, onClose }: TrashModalProps) {
  useBodyScrollLock(isOpen);
  useEscapeKey(isOpen, onClose);
  const [trash, setTrash] = useState<TrashSummary>({ albums: [], photos: [] });
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTrash(auth);
      setTrash(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat tempat sampah.');
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    if (isOpen) {
      setConfirmEmpty(false);
      loadTrash();
    }
  }, [isOpen, loadTrash]);

  if (!isOpen) return null;

  const totalItems = trash.albums.length + trash.photos.length;

  const handleRestore = async (type: 'album' | 'photo', id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await restoreFromTrash(
        type === 'album' ? { albumIds: [id] } : { photoIds: [id] },
        auth
      );
      await loadTrash();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulihkan item.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async (type: 'album' | 'photo', id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await purgeTrash(
        type === 'album' ? { albumIds: [id] } : { photoIds: [id] },
        auth
      );
      await loadTrash();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus permanen.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyAll = async () => {
    setBusyId('empty-all');
    setError(null);
    try {
      await purgeTrash({ emptyAll: true }, auth);
      setConfirmEmpty(false);
      await loadTrash();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengosongkan sampah.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tempat Sampah"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 pb-safe shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-stone-200 dark:border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
              <Trash2 className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Tempat Sampah ({totalItems})
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                Pulihkan album/foto yang terhapus atau hapus permanen dari server
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-12 text-stone-400">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : totalItems === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-200 dark:border-neutral-800 py-12 text-center">
              <Trash2 className="w-8 h-8 text-stone-300 dark:text-neutral-700 mx-auto mb-2" />
              <p className="text-sm font-medium text-stone-600 dark:text-neutral-300">
                Tempat sampah kosong
              </p>
              <p className="mt-1 text-xs text-stone-400">
                Album atau foto yang dihapus akan muncul di sini sebelum dihapus permanen.
              </p>
            </div>
          ) : (
            <>
              {trash.albums.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                    Album ({trash.albums.length})
                  </h3>
                  {trash.albums.map((alb) => (
                    <div
                      key={alb.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50/70 dark:bg-neutral-950/70 px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-200">
                            {alb.name}
                          </p>
                          <p className="text-[10px] text-stone-400">
                            Dihapus {alb.deletedAt ? new Date(alb.deletedAt).toLocaleDateString('id-ID') : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === alb.id}
                          onClick={() => handleRestore('album', alb.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Pulihkan
                        </button>
                        <button
                          type="button"
                          disabled={busyId === alb.id}
                          onClick={() => handlePurge('album', alb.id)}
                          aria-label={`Hapus permanen album ${alb.name}`}
                          title="Hapus permanen"
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {trash.photos.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                    Foto & Video ({trash.photos.length})
                  </h3>
                  {trash.photos.map((pho) => (
                    <div
                      key={pho.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50/70 dark:bg-neutral-950/70 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={pho.thumbUrl || pho.url}
                          alt={pho.title}
                          loading="lazy"
                          className="h-10 w-10 rounded-lg object-cover bg-stone-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-200">
                            {pho.title}
                          </p>
                          <p className="text-[10px] text-stone-400">
                            {pho.albumName || 'Galeri Utama'} ·{' '}
                            {pho.deletedAt ? new Date(pho.deletedAt).toLocaleDateString('id-ID') : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === pho.id}
                          onClick={() => handleRestore('photo', pho.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Pulihkan
                        </button>
                        <button
                          type="button"
                          disabled={busyId === pho.id}
                          onClick={() => handlePurge('photo', pho.id)}
                          title="Hapus permanen"
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {totalItems > 0 && (
          <div className="border-t border-stone-200 dark:border-neutral-800 px-5 py-3 bg-stone-50 dark:bg-neutral-950 flex items-center justify-between gap-2">
            {confirmEmpty ? (
              <>
                <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  Hapus permanen semua {totalItems} item?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(false)}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-stone-600 dark:text-neutral-300"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busyId === 'empty-all'}
                    onClick={handleEmptyAll}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    {busyId === 'empty-all' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Ya, Kosongkan
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-[11px] text-stone-500">Hapus permanen membebaskan ruang server.</span>
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Kosongkan Sampah
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
