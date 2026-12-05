import {
  Cloud,
  FolderOpen,
  History,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Shield,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { type AuthContextHeaders, fetchActivityLogs } from '../lib/api';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { ActivityCategory, ActivityLogItem } from '../types/gallery';

interface ActivityLogModalProps {
  isOpen: boolean;
  auth: AuthContextHeaders;
  refreshKey?: number;
  onClose: () => void;
}

const CATEGORY_TABS: Array<{ id: ActivityCategory; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'media', label: 'Media' },
  { id: 'album', label: 'Album' },
  { id: 'drive', label: 'Google Drive' },
  { id: 'auth', label: 'Akun & Akses' },
];

const ACTION_LABELS: Record<string, string> = {
  photo_uploaded: 'Unggah Media',
  photo_updated: 'Ubah Info Media',
  photo_trashed: 'Hapus Media',
  photo_moved: 'Pindah Media',
  album_created: 'Buat Album',
  album_updated: 'Ubah Album',
  album_trashed: 'Hapus Album',
  drive_connected: 'Hubungkan Drive',
  drive_disconnected: 'Putuskan Drive',
  drive_two_way_sync: 'Sinkronisasi 2 Arah',
  drive_item_pulled: 'Tarik dari Drive',
  drive_item_pushed: 'Kirim ke Drive',
  drive_item_trashed: 'Sinkron Hapus Drive',
  user_registered: 'Pendaftaran Akun',
  user_login: 'Masuk Workspace',
  user_role_updated: 'Ubah Peran Anggota',
  share_link_created: 'Buat Link Berbagi',
  settings_updated: 'Pengaturan Workspace',
  trash_restored: 'Pulihkan dari Sampah',
  trash_purged: 'Kosongkan Sampah',
  samples_cleared: 'Bersihkan Sampel',
};

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function renderEntityIcon(entityType: string, source: string) {
  if (source === 'drive' || entityType === 'drive') {
    return <Cloud className="w-4 h-4 text-sky-500" />;
  }
  if (entityType === 'photo') {
    return <ImageIcon className="w-4 h-4 text-indigo-500" />;
  }
  if (entityType === 'album') {
    return <FolderOpen className="w-4 h-4 text-amber-500" />;
  }
  if (entityType === 'user' || entityType === 'share') {
    return <UserCheck className="w-4 h-4 text-emerald-500" />;
  }
  if (entityType === 'settings') {
    return <Shield className="w-4 h-4 text-violet-500" />;
  }
  return <Sparkles className="w-4 h-4 text-stone-400" />;
}

export function ActivityLogModal({ isOpen, auth, refreshKey = 0, onClose }: ActivityLogModalProps) {
  const [category, setCategory] = useState<ActivityCategory>('all');
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const loadLogs = useCallback(
    async (opts?: { append?: boolean; offset?: number }) => {
      const append = Boolean(opts?.append);
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetchActivityLogs(
          {
            category,
            limit: 40,
            offset: opts?.offset || 0,
          },
          auth
        );
        setTotal(res.total);
        setHasMore(res.hasMore);
        setLogs((prev) => (append ? [...prev, ...res.logs] : res.logs));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat log aktivitas.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [category, auth]
  );

  useEffect(() => {
    if (!isOpen) return;
    void loadLogs({ append: false, offset: 0 });
  }, [isOpen, loadLogs, refreshKey]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Log Aktivitas Workspace"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 dark:border-neutral-800 px-4 sm:px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
              <History className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 truncate">
                Log Aktivitas Workspace
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-neutral-400 truncate">
                Riwayat sinkronisasi Google Drive, unggahan, album &amp; akun ({total} catatan)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadLogs({ append: false, offset: 0 })}
              aria-label="Segarkan log aktivitas"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 dark:border-neutral-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 dark:hover:text-stone-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-stone-200/80 dark:border-neutral-800 px-4 sm:px-5 py-2.5 shrink-0 bg-stone-50/70 dark:bg-neutral-950/40">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`h-8 rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-2.5 pb-safe">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading && logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-stone-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500 mb-2" />
              <span className="text-xs">Memuat log aktivitas workspace...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-200 dark:border-neutral-800 py-12 px-4 text-center">
              <History className="w-8 h-8 text-stone-300 dark:text-neutral-700 mx-auto mb-2" />
              <p className="text-xs font-medium text-stone-600 dark:text-neutral-300">
                Belum ada catatan aktivitas untuk kategori ini.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {logs.map((item) => {
                  const actionLabel = ACTION_LABELS[item.action] || item.action;
                  const sourceBadge =
                    item.source === 'drive'
                      ? {
                          label: 'Drive',
                          cls: 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300',
                        }
                      : item.source === 'system'
                        ? {
                            label: 'Sistem',
                            cls: 'bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-300',
                          }
                        : {
                            label: 'Web',
                            cls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
                          };

                  return (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 rounded-xl border border-stone-200/80 dark:border-neutral-800 bg-stone-50/50 dark:bg-neutral-950/50 p-3"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-neutral-900 border border-stone-200/80 dark:border-neutral-800 shrink-0 mt-0.5">
                        {renderEntityIcon(item.entityType, item.source)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                              {actionLabel}
                            </span>
                            {item.entityName && (
                              <span className="truncate max-w-[200px] rounded-md bg-stone-200/70 dark:bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-stone-700 dark:text-stone-200">
                                {item.entityName}
                              </span>
                            )}
                            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${sourceBadge.cls}`}>
                              {sourceBadge.label}
                            </span>
                          </div>
                          <span className="text-[10px] text-stone-400 dark:text-neutral-500 whitespace-nowrap">
                            {formatTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-stone-600 dark:text-neutral-300 leading-snug">
                          {item.details}
                        </p>
                        <div className="flex items-center gap-1.5 text-[10px] text-stone-500 dark:text-neutral-400">
                          <span className="font-semibold text-stone-700 dark:text-stone-200">
                            {item.actorName}
                          </span>
                          <span>·</span>
                          <span className="uppercase tracking-wide">{item.actorRole}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {hasMore && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadLogs({ append: true, offset: logs.length })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Muat Lebih Banyak</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
