import {
  BookOpen,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  Images,
  Link2,
  Loader2,
  QrCode,
  Share2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type AuthContextHeaders,
  createShareLink,
  deleteShareLink,
  fetchShareLinks,
} from '../lib/api';
import { useBodyScrollLock, useEscapeKey } from '../lib/scrollLock';
import type {
  AlbumItem,
  ShareAssignedRole,
  ShareExpiryOption,
  ShareLinkItem,
  ShareMode,
} from '../types/gallery';
import { SearchableAlbumSelect } from './SearchableAlbumSelect';

interface ShareAlbumModalProps {
  isOpen: boolean;
  isAdmin?: boolean;
  isAuthenticated?: boolean;
  currentAlbumId: string | null;
  currentAlbumName: string;
  allAlbums?: AlbumItem[];
  auth: AuthContextHeaders;
  onClose: () => void;
}

const EXPIRY_OPTIONS: Array<{ value: ShareExpiryOption; label: string }> = [
  { value: '24h', label: '24 Jam' },
  { value: '7d', label: '7 Hari' },
  { value: '30d', label: '30 Hari' },
  { value: 'never', label: 'Tanpa Batas' },
];

const ROLE_LABELS: Record<ShareAssignedRole, string> = {
  viewer: 'Penonton (Lihat saja)',
  contributor: 'Kontributor (Upload & Album)',
  admin: 'Admin Workspace',
};

export function ShareAlbumModal({
  isOpen,
  isAdmin,
  isAuthenticated = false,
  currentAlbumId,
  currentAlbumName,
  allAlbums = [],
  auth,
  onClose,
}: ShareAlbumModalProps) {
  useBodyScrollLock(isOpen);
  useEscapeKey(isOpen, onClose);
  const effectiveIsAdmin = isAdmin ?? Boolean(auth.adminToken);
  const canCreateShare = Boolean(isAuthenticated || effectiveIsAdmin || auth.userToken);
  const [targetAlbumId, setTargetAlbumId] = useState<string>(currentAlbumId || '');
  const [title, setTitle] = useState(currentAlbumName || 'Kenangan GALERI KAMERA');
  const [mode, setMode] = useState<ShareMode>('gallery');
  const [assignedRole, setAssignedRole] = useState<ShareAssignedRole>('contributor');
  const [expiresIn, setExpiresIn] = useState<ShareExpiryOption>('7d');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdShare, setCreatedShare] = useState<ShareLinkItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [existingLinks, setExistingLinks] = useState<ShareLinkItem[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTargetAlbumId(currentAlbumId || '');
    setTitle(currentAlbumName || 'Kenangan GALERI KAMERA');
    setAssignedRole('contributor');
    setError(null);
    setCreatedShare(null);
    setQrDataUrl(null);
    setCopied(false);

    if (effectiveIsAdmin) {
      setLoadingLinks(true);
      fetchShareLinks(auth)
        .then(setExistingLinks)
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Gagal memuat daftar tautan berbagi.');
        })
        .finally(() => setLoadingLinks(false));
    }
  }, [isOpen, currentAlbumId, currentAlbumName, effectiveIsAdmin, auth]);

  const buildShareUrl = (token: string) => `${window.location.origin}/?share=${encodeURIComponent(token)}`;

  const renderQr = async (token: string) => {
    try {
      const { default: QRCode } = await import('qrcode');
      const url = buildShareUrl(token);
      const dataUrl = await QRCode.toDataURL(url, {
        width: 320,
        margin: 2,
        color: { dark: '#1e1b4b', light: '#ffffff' },
        errorCorrectionLevel: 'M',
      });
      setQrDataUrl(dataUrl);
    } catch {
      setError('Gagal membuat kode QR untuk tautan berbagi.');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateShare) {
      setError('Silakan masuk ke akun atau aktifkan Mode Admin terlebih dahulu untuk membuat tautan berbagi.');
      return;
    }
    setLoading(true);
    setError(null);
    const resolvedAlbumName = targetAlbumId
      ? allAlbums.find((a) => a.id === targetAlbumId)?.name || currentAlbumName
      : 'Semua Foto Workspace';
    try {
      const link = await createShareLink(
        {
          albumId: targetAlbumId || null,
          mode,
          assignedRole: effectiveIsAdmin ? assignedRole : assignedRole === 'admin' ? 'contributor' : assignedRole,
          title: title.trim() || resolvedAlbumName || 'Kenangan GALERI KAMERA',
          expiresIn,
        },
        auth
      );
      setCreatedShare(link);
      await renderQr(link.token);
      if (effectiveIsAdmin) {
        setExistingLinks((prev) => [link, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat tautan berbagi.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Gagal menyalin tautan otomatis. Silakan salin manual.');
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !createdShare) return;
    const anchor = document.createElement('a');
    anchor.href = qrDataUrl;
    anchor.download = `qr-${createdShare.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleNativeShare = async () => {
    if (!createdShare || !navigator.share) return;
    try {
      await navigator.share({
        title: `${createdShare.title} — GALERI KAMERA`,
        text:
          createdShare.mode === 'flipbook'
            ? `Buka Flipbook interaktif "${createdShare.title}" di GALERI KAMERA`
            : `Lihat galeri foto "${createdShare.title}" di GALERI KAMERA`,
        url: buildShareUrl(createdShare.token),
      });
    } catch {
      // user cancelled share sheet
    }
  };

  const handleRevoke = async (id: string) => {
    if (!effectiveIsAdmin) return;
    try {
      await deleteShareLink(id, auth);
      setExistingLinks((prev) => prev.filter((item) => item.id !== id));
      if (createdShare?.id === id) {
        setCreatedShare(null);
        setQrDataUrl(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencabut tautan.');
    }
  };

  if (!isOpen) return null;

  const shareUrl = createdShare ? buildShareUrl(createdShare.token) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 pb-safe shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-stone-200 dark:border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Bagikan via Link & QR Code
              </h2>
              <p className="text-xs text-stone-500 dark:text-neutral-400">
                Target:{' '}
                {targetAlbumId
                  ? `Album "${allAlbums.find((a) => a.id === targetAlbumId)?.name || currentAlbumName}"`
                  : 'Semua Foto Workspace'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!canCreateShare && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              Untuk mencegah penyalahgunaan tautan publik, silakan masuk ke akun Anda atau aktifkan Mode Admin terlebih dahulu sebelum membuat Link/QR baru.
            </div>
          )}

          {!createdShare ? (
            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  Judul Tampilan Bersama
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                  required
                  placeholder="Misal: Liburan Keluarga 2026"
                  className="w-full h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {allAlbums.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                    Album Tujuan (Cari & Tekan Enter)
                  </label>
                  <SearchableAlbumSelect
                    albums={allAlbums}
                    value={targetAlbumId}
                    onChange={(nextId) => {
                      setTargetAlbumId(nextId);
                      const picked = allAlbums.find((a) => a.id === nextId);
                      if (picked) {
                        setTitle(picked.name);
                      } else if (!nextId) {
                        setTitle('Workspace GALERI KAMERA');
                      }
                    }}
                    rootLabel="Semua Foto Workspace"
                    ariaLabel="Pilih album untuk dibagikan"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  Tentukan Peran Penerima Sebelum Kirim
                </label>
                <div className={`grid gap-2 ${effectiveIsAdmin ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => setAssignedRole('contributor')}
                    className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition-all ${
                      assignedRole === 'contributor'
                        ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-200'
                        : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/60 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <UploadCloud className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">Kontributor</div>
                      <div className="text-[11px] opacity-75 leading-tight">
                        Upload foto &amp; buat album ke Drive
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAssignedRole('viewer')}
                    className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition-all ${
                      assignedRole === 'viewer'
                        ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-200'
                        : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/60 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <Eye className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">Penonton</div>
                      <div className="text-[11px] opacity-75 leading-tight">
                        Lihat &amp; unduh saja
                      </div>
                    </div>
                  </button>

                  {effectiveIsAdmin && (
                    <button
                      type="button"
                      onClick={() => setAssignedRole('admin')}
                      className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition-all ${
                        assignedRole === 'admin'
                          ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-200'
                          : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/60 text-stone-700 dark:text-stone-300'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">Admin</div>
                        <div className="text-[11px] opacity-75 leading-tight">
                          Kelola penuh workspace
                        </div>
                      </div>
                    </button>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-stone-500 dark:text-neutral-400">
                  Penerima link/QR wajib daftar atau masuk akun sebelum membuka isi workspace.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  Mode Buka Penerima
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMode('gallery')}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all ${
                      mode === 'gallery'
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                        : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/60 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <Images className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold">Galeri Foto</div>
                      <div className="text-[11px] opacity-75">Grid & Lightbox</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('flipbook')}
                    className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all ${
                      mode === 'flipbook'
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                        : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800/60 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold">Langsung Flipbook</div>
                      <div className="text-[11px] opacity-75">Mode buku interaktif</div>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  Masa Berlaku Tautan
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {EXPIRY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setExpiresIn(opt.value)}
                      className={`h-10 rounded-xl border text-xs font-medium transition-colors ${
                        expiresIn === opt.value
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-800/60 text-stone-700 dark:text-stone-300 hover:border-indigo-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !canCreateShare}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                Buat Link & QR Code
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col items-center rounded-2xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-5 text-center">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="QR Code Tautan Berbagi"
                    className="h-48 w-48 rounded-xl border border-stone-200 bg-white p-2 shadow-sm"
                  />
                )}
                <p className="mt-3 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {createdShare.title}
                </p>
                <span className="mt-1 inline-flex items-center gap-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  Peran: {ROLE_LABELS[createdShare.assignedRole || 'contributor']}
                </span>
                <p className="mt-1 inline-flex items-center gap-1 text-xs text-stone-500 dark:text-neutral-400">
                  <Clock className="w-3.5 h-3.5" />
                  {createdShare.mode === 'flipbook' ? 'Mode Flipbook' : 'Mode Galeri'} ·{' '}
                  {createdShare.expiresAt
                    ? `Berlaku s/d ${new Date(createdShare.expiresAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}`
                    : 'Aktif permanen'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-3 py-2 text-xs text-stone-700 dark:text-stone-300"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(shareUrl)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shrink-0"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Tersalin' : 'Salin'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 py-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                >
                  <Download className="w-4 h-4" />
                  Unduh QR (PNG)
                </button>
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-stone-900 dark:bg-stone-100 py-2.5 text-xs font-semibold text-white dark:text-stone-900 hover:opacity-90"
                  >
                    <Share2 className="w-4 h-4" />
                    Bagikan Langsung
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedShare(null);
                      setQrDataUrl(null);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 py-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                  >
                    Buat Tautan Baru
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Active share links list for Admin */}
          {effectiveIsAdmin && (
            <div className="border-t border-stone-200 dark:border-neutral-800 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-neutral-400">
                  Tautan Aktif ({existingLinks.length})
                </h3>
                {loadingLinks && <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-400" />}
              </div>
              {existingLinks.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-neutral-400">
                  Belum ada tautan berbagi yang dibuat.
                </p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {existingLinks.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/80 dark:border-neutral-800 bg-stone-50/70 dark:bg-neutral-950/60 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-stone-800 dark:text-stone-200">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-neutral-400">
                          {item.mode === 'flipbook' ? 'Flipbook' : 'Galeri'} ·{' '}
                          {item.albumName || 'Workspace'} ·{' '}
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            {item.assignedRole === 'admin'
                              ? 'Admin'
                              : item.assignedRole === 'viewer'
                                ? 'Penonton'
                                : 'Kontributor'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label="Tampilkan kode QR"
                          title="Tampilkan QR"
                          onClick={() => {
                            setCreatedShare(item);
                            void renderQr(item.token);
                          }}
                          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70 dark:hover:bg-neutral-800 hover:text-indigo-600"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Salin tautan berbagi"
                          title="Salin link"
                          onClick={() => handleCopy(buildShareUrl(item.token))}
                          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70 dark:hover:bg-neutral-800 hover:text-indigo-600"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Cabut tautan berbagi"
                          title="Cabut tautan"
                          onClick={() => handleRevoke(item.id)}
                          className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-100 dark:hover:bg-rose-950/50 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
