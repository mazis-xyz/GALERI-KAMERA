import {
  Check,
  Crop,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCcw,
  RotateCw,
  Save,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type AuthContextHeaders, createPhotoRecord, uploadImageBlob } from '../lib/api';
import { syncPhotoToGoogleDrive } from '../lib/googleDrive';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AlbumItem, PhotoItem } from '../types/gallery';
import { SearchableAlbumSelect } from './SearchableAlbumSelect';

interface PhotoEditorModalProps {
  photo: PhotoItem | null;
  allAlbums: AlbumItem[];
  auth: AuthContextHeaders;
  canSave?: boolean;
  googleAccessToken?: string | null;
  driveAutoSync?: boolean;
  onDriveAuthExpired?: () => void;
  onRequireAdmin: () => void;
  onClose: () => void;
  onSavedPhoto: (photo: PhotoItem, driveSynced?: boolean) => void;
}

type AspectPreset = 'original' | '1:1' | '4:3' | '16:9' | '4:5' | '9:16';

interface EditorState {
  presetId: string;
  brightness: number; // 50..150
  contrast: number; // 50..150
  saturation: number; // 0..200
  warmth: number; // -50..50
  vignette: number; // 0..100
  rotation: number; // 0 | 90 | 180 | 270
  flipH: boolean;
  flipV: boolean;
  aspect: AspectPreset;
}

interface FilterPreset {
  id: string;
  name: string;
  swatch: string;
  values: Pick<EditorState, 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'vignette'>;
}

const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'asli',
    name: 'Asli',
    swatch: 'from-stone-200 to-stone-400',
    values: { brightness: 100, contrast: 100, saturation: 100, warmth: 0, vignette: 0 },
  },
  {
    id: 'warm-sunset',
    name: 'Warm Sunset',
    swatch: 'from-amber-300 to-rose-400',
    values: { brightness: 104, contrast: 106, saturation: 118, warmth: 26, vignette: 18 },
  },
  {
    id: 'kodak-film',
    name: 'Kodak Film',
    swatch: 'from-yellow-200 to-amber-500',
    values: { brightness: 103, contrast: 112, saturation: 110, warmth: 16, vignette: 24 },
  },
  {
    id: 'vintage-sepia',
    name: 'Vintage Sepia',
    swatch: 'from-amber-200 to-stone-600',
    values: { brightness: 98, contrast: 105, saturation: 55, warmth: 34, vignette: 35 },
  },
  {
    id: 'bw-klasik',
    name: 'B&W Klasik',
    swatch: 'from-neutral-300 to-neutral-900',
    values: { brightness: 102, contrast: 124, saturation: 0, warmth: 0, vignette: 28 },
  },
  {
    id: 'pastel-soft',
    name: 'Pastel Soft',
    swatch: 'from-pink-200 to-indigo-200',
    values: { brightness: 110, contrast: 90, saturation: 92, warmth: 8, vignette: 8 },
  },
  {
    id: 'vivid-pop',
    name: 'Vivid Pop',
    swatch: 'from-fuchsia-400 to-cyan-400',
    values: { brightness: 104, contrast: 118, saturation: 140, warmth: 4, vignette: 10 },
  },
  {
    id: 'cool-nordic',
    name: 'Cool Nordic',
    swatch: 'from-sky-200 to-slate-500',
    values: { brightness: 102, contrast: 108, saturation: 85, warmth: -22, vignette: 16 },
  },
];

const ASPECT_OPTIONS: Array<{ id: AspectPreset; label: string; ratio: number | null }> = [
  { id: 'original', label: 'Asli', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

const DEFAULT_STATE: EditorState = {
  presetId: 'asli',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  vignette: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  aspect: 'original',
};

function renderEditedImage(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  state: EditorState,
  maxDimension: number,
  cachedBase?: { canvas: HTMLCanvasElement; key: string }
) {
  const rotRad = (state.rotation * Math.PI) / 180;
  const swapped = state.rotation === 90 || state.rotation === 270;
  const rawW = swapped ? img.naturalHeight : img.naturalWidth;
  const rawH = swapped ? img.naturalWidth : img.naturalHeight;

  // Downscale offscreen base canvas to maxDimension so live slider drags never allocate 48MB full-res buffers
  const baseScale = Math.min(1, maxDimension / Math.max(rawW, rawH));
  const rotatedW = Math.max(1, Math.round(rawW * baseScale));
  const rotatedH = Math.max(1, Math.round(rawH * baseScale));
  const drawW = Math.max(1, Math.round(img.naturalWidth * baseScale));
  const drawH = Math.max(1, Math.round(img.naturalHeight * baseScale));
  const cacheKey = `${img.src}|${state.rotation}|${state.flipH}|${state.flipV}|${maxDimension}`;

  let baseCanvas: HTMLCanvasElement;
  if (cachedBase && cachedBase.key === cacheKey) {
    baseCanvas = cachedBase.canvas;
  } else {
    baseCanvas = cachedBase ? cachedBase.canvas : document.createElement('canvas');
    baseCanvas.width = rotatedW;
    baseCanvas.height = rotatedH;
    const bCtx = baseCanvas.getContext('2d');
    if (!bCtx) return;

    bCtx.save();
    bCtx.clearRect(0, 0, rotatedW, rotatedH);
    bCtx.translate(rotatedW / 2, rotatedH / 2);
    bCtx.rotate(rotRad);
    bCtx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
    bCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    bCtx.restore();
    if (cachedBase) {
      cachedBase.key = cacheKey;
    }
  }

  // Step 2: compute centered aspect crop on rotated canvas
  const aspectDef = ASPECT_OPTIONS.find((a) => a.id === state.aspect);
  let cropW = rotatedW;
  let cropH = rotatedH;
  if (aspectDef?.ratio) {
    const currentRatio = rotatedW / rotatedH;
    if (currentRatio > aspectDef.ratio) {
      cropW = Math.round(rotatedH * aspectDef.ratio);
    } else {
      cropH = Math.round(rotatedW / aspectDef.ratio);
    }
  }
  const cropX = Math.floor((rotatedW - cropW) / 2);
  const cropY = Math.floor((rotatedH - cropH) / 2);

  // Step 3: scale cleanly to maxDimension
  const scale = Math.min(1, maxDimension / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const sepiaWarm = state.warmth > 0 ? state.warmth * 0.65 : 0;
  ctx.filter = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%) sepia(${sepiaWarm}%)`;
  ctx.drawImage(baseCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
  ctx.filter = 'none';

  // Warm / Cool color tint wash
  if (state.warmth !== 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    if (state.warmth > 0) {
      ctx.fillStyle = `rgba(255, 168, 76, ${(state.warmth / 50) * 0.28})`;
    } else {
      ctx.fillStyle = `rgba(74, 158, 255, ${(Math.abs(state.warmth) / 50) * 0.3})`;
    }
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Vignette overlay
  if (state.vignette > 0) {
    const grad = ctx.createRadialGradient(
      outW / 2,
      outH / 2,
      Math.min(outW, outH) * 0.28,
      outW / 2,
      outH / 2,
      Math.hypot(outW, outH) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(state.vignette / 100) * 0.72})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  }
}

export function PhotoEditorModal({
  photo,
  allAlbums,
  auth,
  canSave,
  googleAccessToken,
  driveAutoSync = true,
  onDriveAuthExpired,
  onRequireAdmin,
  onClose,
  onSavedPhoto,
}: PhotoEditorModalProps) {
  const [state, setState] = useState<EditorState>(DEFAULT_STATE);
  const [activeTab, setActiveTab] = useState<'presets' | 'adjust' | 'crop'>('presets');
  const [targetAlbumId, setTargetAlbumId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const previewBaseRef = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const [imageReady, setImageReady] = useState(false);

  useBodyScrollLock(Boolean(photo));

  useEffect(() => {
    if (!photo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        if (dialogs.length <= 2) onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photo, onClose]);

  useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    setState(DEFAULT_STATE);
    setTargetAlbumId(photo.albumId || '');
    setError(null);
    setSavedNotice(null);
    setImageReady(false);
    previewBaseRef.current = null;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      if (cancelled) return;
      setError('Gagal memuat sumber foto untuk diedit.');
    };
    img.src = photo.url;
    return () => {
      cancelled = true;
    };
  }, [photo]);

  useEffect(() => {
    if (!imageReady || !imgRef.current || !canvasRef.current) return;
    if (!previewBaseRef.current) {
      previewBaseRef.current = { canvas: document.createElement('canvas'), key: '' };
    }
    renderEditedImage(imgRef.current, canvasRef.current, state, 1080, previewBaseRef.current);
  }, [imageReady, state]);

  if (!photo) return null;

  const applyPreset = (preset: FilterPreset) => {
    setState((prev) => ({
      ...prev,
      presetId: preset.id,
      ...preset.values,
    }));
  };

  const renderFullResBlob = async (): Promise<{ blob: Blob; width: number; height: number }> => {
    if (!imgRef.current) throw new Error('Gambar belum siap.');
    const exportCanvas = document.createElement('canvas');
    renderEditedImage(imgRef.current, exportCanvas, state, 2400);
    const blob = await new Promise<Blob>((resolve, reject) => {
      exportCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal mengekspor hasil edit.'))),
        'image/jpeg',
        0.93
      );
    });
    return { blob, width: exportCanvas.width, height: exportCanvas.height };
  };

  const handleDownload = async () => {
    try {
      const { blob } = await renderFullResBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${photo.title.replace(/[^a-zA-Z0-9_-]+/g, '-')}-edit.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh gambar.');
    }
  };

  const allowedToSave = canSave ?? Boolean(auth.adminToken);

  const handleSaveToAlbum = async () => {
    if (!allowedToSave) {
      onRequireAdmin();
      return;
    }
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const { blob, width, height } = await renderFullResBlob();
      const fileName = `${photo.title.replace(/[^a-zA-Z0-9_-]+/g, '-')}-edit.jpg`;
      const uploaded = await uploadImageBlob(blob, fileName, auth);
      let created = await createPhotoRecord(
        {
          albumId: targetAlbumId || null,
          title: `${photo.title} (Edit)`,
          caption: photo.caption || `Diedit dengan preset ${state.presetId}`,
          storageKey: uploaded.storageKey,
          width,
          height,
          takenAt: photo.takenAt,
        },
        auth
      );
      let driveSynced = Boolean(created.driveFileId);
      if (!created.driveFileId && googleAccessToken && driveAutoSync) {
        try {
          created = await syncPhotoToGoogleDrive({
            photo: created,
            blob,
            fileName,
            allAlbums: allAlbums.map((a) => ({ ...a })),
            accessToken: googleAccessToken,
            auth,
          });
          driveSynced = true;
        } catch (driveErr) {
          const msg = driveErr instanceof Error ? driveErr.message : '';
          if (msg.toLowerCase().includes('auth') || msg.includes('401') || msg.toLowerCase().includes('credential')) {
            onDriveAuthExpired?.();
          }
        }
      }
      onSavedPhoto(created, driveSynced);
      setSavedNotice(
        driveSynced
          ? 'Hasil edit disimpan ke album & Google Drive!'
          : 'Hasil edit berhasil disimpan ke album!'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan hasil edit.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Editor Foto ${photo.title}`}
      className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 text-white"
    >
      {/* Top Bar */}
      <div className="pt-safe border-b border-white/10 bg-neutral-900/90">
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Editor"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">Edit Foto Cepat</h2>
              <p className="truncate text-[11px] text-white/60">{photo.title}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setState(DEFAULT_STATE)}
              className="h-9 rounded-xl border border-white/15 px-2.5 text-xs font-medium text-white/85 hover:bg-white/10"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-2.5 sm:px-3 text-xs font-semibold text-white"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Unduh</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveToAlbum}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 text-xs font-semibold text-white disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{allowedToSave ? 'Simpan' : 'Masuk & Simpan'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {/* Live Canvas Preview */}
        <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden bg-neutral-950 p-3 sm:p-6">
          {!imageReady && !error && (
            <div className="flex items-center gap-2 text-xs text-white/60">
              <Loader2 className="w-4 h-4 animate-spin" />
              Memuat foto...
            </div>
          )}
          <canvas
            ref={canvasRef}
            className={`max-h-full max-w-full rounded-lg shadow-2xl transition-opacity ${
              imageReady ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {(error || savedNotice) && (
            <div
              className={`absolute bottom-3 left-1/2 -translate-x-1/2 rounded-xl px-4 py-2 text-xs font-medium shadow-lg whitespace-nowrap ${
                error ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
              }`}
            >
              {error ? error : (
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5" />
                  {savedNotice}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Control Panel */}
        <div className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-white/10 bg-neutral-900 flex flex-col h-[38dvh] lg:h-auto pb-safe lg:pb-0">
          {/* Tabs */}
          <div className="grid grid-cols-3 border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('presets')}
              className={`flex h-11 items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'presets'
                  ? 'border-indigo-500 text-indigo-400 bg-white/5'
                  : 'border-transparent text-white/65 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Filter
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('adjust')}
              className={`flex h-11 items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'adjust'
                  ? 'border-indigo-500 text-indigo-400 bg-white/5'
                  : 'border-transparent text-white/65 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              Warna
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('crop')}
              className={`flex h-11 items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'crop'
                  ? 'border-indigo-500 text-indigo-400 bg-white/5'
                  : 'border-transparent text-white/65 hover:text-white'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              Potong & Putar
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-4">
            {activeTab === 'presets' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                {FILTER_PRESETS.map((preset) => {
                  const active = state.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all ${
                        active
                          ? 'border-indigo-400 bg-indigo-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className={`h-7 w-7 rounded-lg bg-gradient-to-br ${preset.swatch} shrink-0 border border-white/20`}
                      />
                      <span className="text-xs font-medium truncate">{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeTab === 'adjust' && (
              <div className="space-y-3.5">
                {[
                  { key: 'brightness' as const, label: 'Kecerahan', min: 50, max: 150, unit: '%' },
                  { key: 'contrast' as const, label: 'Kontras', min: 50, max: 150, unit: '%' },
                  { key: 'saturation' as const, label: 'Saturasi', min: 0, max: 200, unit: '%' },
                  { key: 'warmth' as const, label: 'Kehangatan', min: -50, max: 50, unit: '' },
                  { key: 'vignette' as const, label: 'Vignette', min: 0, max: 100, unit: '%' },
                ].map((slider) => (
                  <div key={slider.key}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-white/80">{slider.label}</span>
                      <span className="font-mono text-white/60">
                        {state[slider.key]}
                        {slider.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      value={state[slider.key]}
                      onChange={(e) =>
                        setState((prev) => ({
                          ...prev,
                          presetId: 'custom',
                          [slider.key]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'crop' && (
              <div className="space-y-4">
                <div>
                  <span className="block text-xs font-semibold text-white/75 mb-2">Putar & Balik</span>
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setState((prev) => ({ ...prev, rotation: (prev.rotation + 270) % 360 }))
                      }
                      className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] hover:bg-white/15"
                    >
                      <RotateCcw className="w-4 h-4" />
                      -90°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setState((prev) => ({ ...prev, rotation: (prev.rotation + 90) % 360 }))
                      }
                      className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] hover:bg-white/15"
                    >
                      <RotateCw className="w-4 h-4" />
                      +90°
                    </button>
                    <button
                      type="button"
                      onClick={() => setState((prev) => ({ ...prev, flipH: !prev.flipH }))}
                      className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] ${
                        state.flipH
                          ? 'border-indigo-400 bg-indigo-500/25'
                          : 'border-white/10 bg-white/5 hover:bg-white/15'
                      }`}
                    >
                      <FlipHorizontal2 className="w-4 h-4" />
                      Balik H
                    </button>
                    <button
                      type="button"
                      onClick={() => setState((prev) => ({ ...prev, flipV: !prev.flipV }))}
                      className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] ${
                        state.flipV
                          ? 'border-indigo-400 bg-indigo-500/25'
                          : 'border-white/10 bg-white/5 hover:bg-white/15'
                      }`}
                    >
                      <FlipVertical2 className="w-4 h-4" />
                      Balik V
                    </button>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-white/75 mb-2">Rasio Potong</span>
                  <div className="grid grid-cols-3 gap-2">
                    {ASPECT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setState((prev) => ({ ...prev, aspect: opt.id }))}
                        className={`rounded-xl border py-2 text-xs font-medium transition-colors ${
                          state.aspect === opt.id
                            ? 'border-indigo-400 bg-indigo-500/25 text-white'
                            : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Target album selector */}
            <div className="dark border-t border-white/10 pt-3">
              <label className="block text-[11px] font-semibold text-white/65 mb-1">
                Simpan hasil edit ke album (Ketik &amp; Enter):
              </label>
              <SearchableAlbumSelect
                albums={allAlbums}
                value={targetAlbumId}
                onChange={setTargetAlbumId}
                variant="compact"
                rootLabel="Galeri Utama"
                ariaLabel="Pilih album simpan hasil edit"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
