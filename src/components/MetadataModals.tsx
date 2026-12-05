import { FolderPen, Image as ImageIcon, Loader2, Lock, Pencil, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { type AuthContextHeaders, updateAlbum, updatePhotoMetadata } from '../lib/api';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AlbumItem, PhotoItem } from '../types/gallery';
import { SearchableAlbumSelect } from './SearchableAlbumSelect';

// 1. Edit Album Modal
interface EditAlbumModalProps {
  album: AlbumItem | null;
  allAlbums: AlbumItem[];
  auth: AuthContextHeaders;
  onClose: () => void;
  onUpdated: (album: AlbumItem) => void;
}

export function EditAlbumModal({
  album,
  allAlbums,
  auth,
  onClose,
  onUpdated,
}: EditAlbumModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(album));

  useEffect(() => {
    if (!album) return;
    setName(album.name);
    setDescription(album.description || '');
    setParentId(album.parentId || '');
    setIsPrivate(album.isPrivate);
    setAccessCode('');
    setNotice(null);
    setError(null);
  }, [album]);

  const excludeParentIds = useMemo(() => {
    const blocked = new Set<string>();
    if (!album) return blocked;
    const queue = [album.id];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (blocked.has(id)) continue;
      blocked.add(id);
      for (const child of allAlbums) {
        if (child.parentId === id) {
          queue.push(child.id);
        }
      }
    }
    return blocked;
  }, [album, allAlbums]);

  if (!album) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAlbum(
        album.id,
        {
          name: name.trim(),
          description: description.trim(),
          parentId: parentId || null,
          isPrivate,
          accessCode: accessCode.trim() || undefined,
        },
        auth
      );
      onUpdated(updated);
      setNotice('Perubahan album berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui album.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Album"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <FolderPen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Edit Album</h2>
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

        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Nama Album
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Deskripsi
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={240}
              className="w-full rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Lokasi Induk Album (Ketik &amp; Enter)
            </label>
            <SearchableAlbumSelect
              albums={allAlbums}
              value={parentId}
              onChange={setParentId}
              excludeIds={excludeParentIds}
              rootLabel="Root (Semua Album)"
              ariaLabel="Pilih induk album"
            />
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-stone-200 dark:border-neutral-800 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
            />
            <Lock className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <span className="block text-xs font-semibold text-stone-800 dark:text-stone-200">
                Album Privat
              </span>
              <span className="block text-[11px] text-stone-500">
                {album.isPrivate
                  ? 'Centang untuk tetap privat; isi kode baru jika ingin mengganti.'
                  : 'Lindungi album ini dengan kode akses.'}
              </span>
            </div>
          </label>

          {isPrivate && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                {album.isPrivate ? 'Kode Akses Baru (Opsional)' : 'Kode Akses'}
              </label>
              <input
                type="password"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder={album.isPrivate ? 'Kosongkan jika kode tetap' : 'Minimal 3 karakter'}
                minLength={accessCode ? 3 : undefined}
                required={!album.isPrivate}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Simpan Perubahan
          </button>
        </form>
      </div>
    </div>
  );
}

// 2. Edit Photo Metadata Modal
interface EditPhotoMetaModalProps {
  photo: PhotoItem | null;
  allAlbums: AlbumItem[];
  auth: AuthContextHeaders;
  onClose: () => void;
  onUpdated: (photo: PhotoItem) => void;
  onSetAlbumCover?: (albumId: string, photoId: string) => Promise<void>;
}

export function EditPhotoMetaModal({
  photo,
  allAlbums,
  auth,
  onClose,
  onUpdated,
  onSetAlbumCover,
}: EditPhotoMetaModalProps) {
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [albumId, setAlbumId] = useState('');
  const [takenDate, setTakenDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(photo));

  useEffect(() => {
    if (!photo) return;
    setTitle(photo.title);
    setCaption(photo.caption || '');
    setAlbumId(photo.albumId || '');
    const parsed = new Date(photo.takenAt || photo.createdAt);
    setTakenDate(!Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '');
    setNotice(null);
    setError(null);
  }, [photo]);

  if (!photo) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updatePhotoMetadata(
        photo.id,
        {
          title: title.trim(),
          caption: caption.trim(),
          albumId: albumId || null,
          takenAt: takenDate ? new Date(`${takenDate}T12:00:00`).toISOString() : undefined,
        },
        auth
      );
      onUpdated(updated);
      setNotice('Info media berhasil diperbarui.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui info foto.');
    } finally {
      setLoading(false);
    }
  };

  const handleMakeCover = async () => {
    const targetAlb = albumId || photo.albumId;
    if (!targetAlb || !onSetAlbumCover) return;
    setCoverBusy(true);
    setError(null);
    setNotice(null);
    try {
      await onSetAlbumCover(targetAlb, photo.id);
      setNotice('Sampul album berhasil diperbarui!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjadikan sampul album.');
    } finally {
      setCoverBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Info ${photo.mediaType === 'video' ? 'Video' : 'Foto'}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Pencil className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Edit Info {photo.mediaType === 'video' ? 'Video' : 'Foto'}
            </h2>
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

        {error && (
          <div className="mb-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Judul
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={120}
              className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Keterangan / Cerita
            </label>
            <textarea
              rows={2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={400}
              placeholder="Tambahkan cerita momen ini..."
              className="w-full rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Album (Ketik &amp; Enter)
              </label>
              <SearchableAlbumSelect
                albums={allAlbums}
                value={albumId}
                onChange={setAlbumId}
                rootLabel="Galeri Utama"
                ariaLabel="Pilih album foto"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Tanggal Momen
              </label>
              <input
                type="date"
                value={takenDate}
                onChange={(e) => setTakenDate(e.target.value)}
                className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 text-xs text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          {(albumId || photo.albumId) && onSetAlbumCover && (
            <button
              type="button"
              disabled={coverBusy}
              onClick={handleMakeCover}
              className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 transition-colors"
            >
              {coverBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Jadikan Sampul (Cover) Album</span>
            </button>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            Simpan Info
          </button>
        </form>
      </div>
    </div>
  );
}
