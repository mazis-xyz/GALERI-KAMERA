import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useBodyScrollLock, useEscapeKey } from '../lib/scrollLock';

interface PWAInstallButtonProps {
  variant?: 'pill' | 'menu-item';
  onActionDone?: () => void;
}

export function PWAInstallButton({ variant = 'pill', onActionDone }: PWAInstallButtonProps) {
  const { canInstallNative, canShowIOSGuide, isInstalled, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  useBodyScrollLock(showGuide);
  useEscapeKey(showGuide, () => setShowGuide(false));

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canInstallNative) {
      await promptInstall();
      onActionDone?.();
    } else {
      setShowGuide(true);
    }
  };

  if (variant === 'pill' && !canInstallNative && !canShowIOSGuide) {
    return null;
  }

  return (
    <>
      {variant === 'menu-item' ? (
        <button
          type="button"
          onClick={handleClick}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
        >
          <Smartphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span>Pasang Aplikasi (PWA)</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Pasang App</span>
        </button>
      )}

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowGuide(false);
            }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-sm overscroll-contain rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-2xl">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <h3
                    id="pwa-install-guide-title"
                    className="text-sm font-semibold text-stone-900 dark:text-stone-100"
                  >
                    Pasang GALERI KAMERA di Perangkat
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Tutup panduan pasang aplikasi"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {canShowIOSGuide ? (
                <ol className="space-y-2 text-xs text-stone-600 dark:text-neutral-300 list-decimal list-inside">
                  <li>
                    Ketuk tombol{' '}
                    <span className="inline-flex items-center font-semibold text-indigo-600 dark:text-indigo-400">
                      <Share className="w-3.5 h-3.5 mx-0.5" /> Bagikan
                    </span>{' '}
                    di bilah bawah Safari.
                  </li>
                  <li>
                    Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama</strong>.
                  </li>
                  <li>
                    Ketuk <strong>Tambah</strong> — GALERI KAMERA siap dibuka seperti aplikasi asli!
                  </li>
                </ol>
              ) : (
                <p className="text-xs text-stone-600 dark:text-neutral-300 leading-relaxed">
                  Buka menu browser Anda (ikon titik tiga di pojok kanan atas) lalu pilih{' '}
                  <strong>Instal Aplikasi</strong> atau <strong>Tambahkan ke Layar Utama</strong> agar GALERI KAMERA
                  bisa dibuka layar penuh dari beranda HP atau desktop.
                </p>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
