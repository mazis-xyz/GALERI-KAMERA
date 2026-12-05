import { AlertTriangle, Cloud, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useBodyScrollLock, useEscapeKey } from '../lib/scrollLock';

interface ConfirmActionModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  driveAffectedCount?: number;
  driveOptionLabel?: string;
  defaultIncludeDrive?: boolean;
  canSyncDrive?: boolean;
  driveNeedsReconnect?: boolean;
  onCancel: () => void;
  onConfirm: (includeDrive: boolean) => Promise<void> | void;
}

export function ConfirmActionModal({
  isOpen,
  title,
  description,
  confirmLabel,
  danger = false,
  driveAffectedCount = 0,
  driveOptionLabel,
  defaultIncludeDrive = true,
  canSyncDrive = false,
  driveNeedsReconnect = false,
  onCancel,
  onConfirm,
}: ConfirmActionModalProps) {
  useBodyScrollLock(isOpen);
  const [includeDrive, setIncludeDrive] = useState(defaultIncludeDrive);
  const [busy, setBusy] = useState(false);
  useEscapeKey(isOpen && !busy, onCancel);

  useEffect(() => {
    if (isOpen) {
      setIncludeDrive(defaultIncludeDrive);
      setBusy(false);
    }
  }, [isOpen, defaultIncludeDrive]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm(canSyncDrive ? includeDrive : false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) onCancel();
      }}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        className="w-full sm:max-w-md overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 pb-safe shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                danger
                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </span>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Tutup"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-neutral-300 mb-4">
          {description}
        </p>

        {driveAffectedCount > 0 && (
          <div className="mb-4 rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
              <Cloud className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>{driveAffectedCount} item terhubung ke Google Drive</span>
            </div>

            {canSyncDrive && driveOptionLabel ? (
              <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includeDrive}
                  onChange={(e) => setIncludeDrive(e.target.checked)}
                  className="mt-0.5 rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs text-stone-700 dark:text-stone-300">{driveOptionLabel}</span>
              </label>
            ) : driveNeedsReconnect ? (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Akun Google Drive belum terhubung di sesi ini, sehingga perubahan hanya berlaku di galeri lokal.
              </p>
            ) : null}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-11 rounded-xl border border-stone-200 dark:border-neutral-700 px-4 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 disabled:opacity-60"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`h-11 inline-flex items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
              danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
