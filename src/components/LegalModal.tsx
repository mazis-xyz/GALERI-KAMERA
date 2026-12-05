import { FileText, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useBodyScrollLock, useEscapeKey } from '../lib/scrollLock';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: 'privacy' | 'terms';
  onClose: () => void;
}

export function LegalModal({ isOpen, initialTab = 'privacy', onClose }: LegalModalProps) {
  useBodyScrollLock(isOpen);
  useEscapeKey(isOpen, onClose);
  const [tab, setTab] = useState<'privacy' | 'terms'>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tab === 'privacy' ? 'Kebijakan Privasi GALERI KAMERA' : 'Ketentuan Layanan GALERI KAMERA'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col overscroll-contain rounded-t-3xl sm:rounded-2xl border border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 pb-safe shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 dark:border-neutral-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            {tab === 'privacy' ? (
              <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            )}
            <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100">
              {tab === 'privacy' ? 'Kebijakan Privasi GALERI KAMERA' : 'Ketentuan Layanan GALERI KAMERA'}
            </h2>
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

        <div className="px-5 pt-3">
          <div className="inline-flex rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-100 dark:bg-neutral-950 p-1">
            <button
              type="button"
              onClick={() => setTab('privacy')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                tab === 'privacy'
                  ? 'bg-white dark:bg-neutral-800 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => setTab('terms')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                tab === 'terms'
                  ? 'bg-white dark:bg-neutral-800 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 dark:text-neutral-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              Ketentuan Layanan
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs sm:text-sm leading-relaxed text-stone-600 dark:text-neutral-300">
          {tab === 'privacy' ? (
            <>
              <p className="text-stone-500 dark:text-neutral-400">
                Terakhir diperbarui: Desember 2026
              </p>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  1. Data yang Kami Simpan
                </h3>
                <p>
                  Saat Anda mendaftar atau masuk ke GALERI KAMERA, kami menyimpan nama tampilan, alamat email, foto profil (jika masuk dengan Google), daftar favorit Anda, serta kata sandi dalam bentuk hash terenkripsi satu arah.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  2. Penggunaan Izin Google Drive
                </h3>
                <p>
                  GALERI KAMERA hanya meminta ruang lingkup akses Google Drive terbatas (<code className="font-mono text-[11px]">drive.file</code>) untuk membuat folder album galeri, mengunggah salinan foto/video Anda, dan mengimpor media yang Anda pilih. Aplikasi tidak membaca atau mengubah berkas Drive pribadi Anda di luar folder GALERI KAMERA.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  3. Cookie Sesi & Keamanan Media
                </h3>
                <p>
                  Sesi masuk disimpan melalui cookie <code className="font-mono text-[11px]">HttpOnly</code> yang aman agar Anda tetap masuk saat memuat ulang halaman. Berkas media dilayani lewat tautan bertanda tangan waktu terbatas, sedangkan album privat dilindungi kode akses khusus.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  4. Hak & Penghapusan Data
                </h3>
                <p>
                  Anda dapat memperbarui profil, mengubah kata sandi, atau memutus koneksi Google Drive kapan saja. Penghapusan permanen media dan penarikan tautan berbagi dapat dilakukan langsung oleh Admin galeri.
                </p>
              </section>
            </>
          ) : (
            <>
              <p className="text-stone-500 dark:text-neutral-400">
                Berlaku untuk seluruh pengguna & pengunjung GALERI KAMERA
              </p>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  1. Penggunaan Galeri
                </h3>
                <p>
                  GALERI KAMERA ditujukan untuk menyimpan, mengkurasi, mengedit kolase, dan membagikan koleksi foto maupun video pribadi secara bertanggung jawab.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  2. Hak Cipta & Konten Pengguna
                </h3>
                <p>
                  Hak cipta seluruh foto, video, judul, dan catatan yang diunggah sepenuhnya tetap menjadi milik pemilik konten masing-masing. Pengguna bertanggung jawab memastikan konten yang dibagikan tidak melanggar hukum atau privasi pihak lain.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  3. Tautan Berbagi & Kode QR
                </h3>
                <p>
                  Setiap tautan berbagi publik atau kode QR yang dibuat dapat diatur masa berlakunya (24 jam, 7 hari, 30 hari, atau tanpa batas) dan dapat dicabut sewaktu-waktu oleh Admin.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="font-semibold text-stone-900 dark:text-stone-100">
                  4. Pencadangan & Ketersediaan
                </h3>
                <p>
                  Sangat disarankan mengaktifkan Google Drive Auto-Sync atau mengunduh arsip JSON/ZIP secara berkala sebagai salinan cadangan koleksi Anda.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="border-t border-stone-200 dark:border-neutral-800 px-5 py-3 flex items-center justify-start gap-3">
          <a
            href={tab === 'privacy' ? '/privacy.html' : '/terms.html'}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline truncate"
          >
            Buka halaman publik ({tab === 'privacy' ? '/privacy.html' : '/terms.html'})
          </a>
        </div>
      </div>
    </div>
  );
}
