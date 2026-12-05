import {
  Check,
  Download,
  ImagePlus,
  Loader2,
  Move,
  RotateCcw,
  Save,
  Search,
  Share2,
  Shuffle,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  COLLAGE_EXPORT_SIZES,
  COLLAGE_TEMPLATES,
  type CollageCategory,
  type CollageSlot,
  type CollageTemplate,
  type ExportSizePreset,
} from '../data/collageTemplates';
import { type AuthContextHeaders, createPhotoRecord, uploadImageBlob } from '../lib/api';
import { syncPhotoToGoogleDrive } from '../lib/googleDrive';
import { useBodyScrollLock } from '../lib/scrollLock';
import type { AlbumItem, PhotoItem } from '../types/gallery';
import { SearchableAlbumSelect } from './SearchableAlbumSelect';

interface CollageStudioModalProps {
  isOpen: boolean;
  photos: PhotoItem[];
  allAlbums: AlbumItem[];
  defaultAlbumId: string | null;
  auth: AuthContextHeaders;
  canSave?: boolean;
  googleAccessToken?: string | null;
  driveAutoSync?: boolean;
  onDriveAuthExpired?: () => void;
  onRequireAdmin: () => void;
  onClose: () => void;
  onSavedPhoto: (photo: PhotoItem, driveSynced?: boolean) => void;
}

interface SlotAdjustment {
  offsetX: number; // -100..100
  offsetY: number; // -100..100
  scale: number; // 1..2.6
}

const CATEGORIES: Array<'Semua' | CollageCategory> = [
  'Semua',
  'Romantis',
  'Bunga & Pastel',
  'Polaroid & Film',
  'Editorial Estetik',
  'Lucu & Manis',
];

function traceSlotPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, shape: CollageSlot['shape']) {
  ctx.beginPath();
  if (shape === 'oval') {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'arch') {
    const r = w / 2;
    const archH = Math.min(r, h * 0.52);
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + archH);
    ctx.arc(x + w / 2, y + archH, w / 2, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  } else if (shape === 'rounded' || shape === 'scallop') {
    const radius = Math.min(w, h) * (shape === 'scallop' ? 0.14 : 0.08);
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawOrnaments(ctx: CanvasRenderingContext2D, tpl: CollageTemplate, W: number, H: number) {
  ctx.save();
  ctx.strokeStyle = tpl.accentColor;
  ctx.fillStyle = tpl.accentColor;

  // Delicate outer double border
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = Math.max(2, W * 0.0025);
  ctx.strokeRect(W * 0.032, H * 0.025, W * 0.936, H * 0.95);

  ctx.globalAlpha = 0.72;
  const drawSparkle = (cx: number, cy: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx, cy, cx + r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + r);
    ctx.quadraticCurveTo(cx, cy, cx - r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy - r);
    ctx.fill();
  };

  const drawHeart = (cx: number, cy: number, s: number) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.4);
    ctx.bezierCurveTo(cx - s, cy - s * 0.4, cx - s * 0.6, cy - s * 1.1, cx, cy - s * 0.35);
    ctx.bezierCurveTo(cx + s * 0.6, cy - s * 1.1, cx + s, cy - s * 0.4, cx, cy + s * 0.4);
    ctx.fill();
  };

  const drawFlower = (cx: number, cy: number, r: number) => {
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.fillStyle = tpl.frameColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawRibbonBow = (cx: number, cy: number, s: number) => {
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.6, cy, s * 0.65, s * 0.35, -0.25, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.6, cy, s * 0.65, s * 0.35, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
    ctx.fill();
  };

  const unit = Math.min(W, H) * 0.022;
  const corners = [
    [W * 0.08, H * 0.065],
    [W * 0.92, H * 0.065],
    [W * 0.08, H * 0.935],
    [W * 0.92, H * 0.935],
  ];

  if (tpl.ornament === 'film') {
    ctx.globalAlpha = 0.28;
    const holeW = W * 0.024;
    const holeH = H * 0.014;
    for (let y = H * 0.07; y < H * 0.93; y += H * 0.045) {
      ctx.fillRect(W * 0.042, y, holeW, holeH);
      ctx.fillRect(W * 0.934, y, holeW, holeH);
    }
  } else {
    for (const [cx, cy] of corners) {
      if (tpl.ornament === 'hearts') drawHeart(cx, cy, unit);
      else if (tpl.ornament === 'floral' || tpl.ornament === 'botanical') drawFlower(cx, cy, unit);
      else if (tpl.ornament === 'ribbon') drawRibbonBow(cx, cy, unit);
      else drawSparkle(cx, cy, unit * 1.15);
    }
  }
  ctx.restore();
}

export function CollageStudioModal({
  isOpen,
  photos,
  allAlbums,
  defaultAlbumId,
  auth,
  canSave,
  googleAccessToken,
  driveAutoSync = true,
  onDriveAuthExpired,
  onRequireAdmin,
  onClose,
  onSavedPhoto,
}: CollageStudioModalProps) {
  const [selectedTemplate, setSelectedTemplate] = useState<CollageTemplate>(COLLAGE_TEMPLATES[0]);
  const [category, setCategory] = useState<'Semua' | CollageCategory>('Semua');
  const [search, setSearch] = useState('');
  const [exportSize, setExportSize] = useState<ExportSizePreset>(COLLAGE_EXPORT_SIZES[0]);
  const [customHeader, setCustomHeader] = useState(COLLAGE_TEMPLATES[0].headerText);
  const [customFooter, setCustomFooter] = useState(COLLAGE_TEMPLATES[0].footerText);
  const [slotPhotoIndexes, setSlotPhotoIndexes] = useState<number[]>([]);
  const [slotAdjustments, setSlotAdjustments] = useState<SlotAdjustment[]>([]);
  const [activeSlot, setActiveSlot] = useState<number>(0);
  const [loadedImages, setLoadedImages] = useState<Record<string, HTMLImageElement>>({});
  const [mobileTab, setMobileTab] = useState<'templates' | 'slots' | 'style'>('templates');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [targetAlbumId, setTargetAlbumId] = useState<string>(defaultAlbumId || '');

  useBodyScrollLock(isOpen);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedUrlsRef = useRef<Record<string, string>>({});
  const draggingRef = useRef<{
    active: boolean;
    slotIdx: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    slotIdx: 0,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        if (dialogs.length <= 1) onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Keep targetAlbumId synced with active album when studio opens, and release decoded bitmap memory when closed
  useEffect(() => {
    if (isOpen) {
      setTargetAlbumId(defaultAlbumId || '');
      setNotice(null);
    } else {
      loadedUrlsRef.current = {};
      setLoadedImages({});
    }
    return () => {
      loadedUrlsRef.current = {};
    };
  }, [isOpen, defaultAlbumId]);

  // Sync slots when template or photo list changes
  useEffect(() => {
    if (!isOpen) return;
    const count = selectedTemplate.slots.length;
    setSlotPhotoIndexes((prev) =>
      Array.from({ length: count }, (_, idx) => {
        if (photos.length === 0) return 0;
        if (prev[idx] !== undefined && prev[idx] < photos.length) return prev[idx];
        return idx % photos.length;
      })
    );
    setSlotAdjustments((prev) =>
      Array.from({ length: count }, (_, idx) => prev[idx] || { offsetX: 0, offsetY: 0, scale: 1 })
    );
    setActiveSlot((prev) => (prev < count ? prev : 0));
    setCustomHeader(selectedTemplate.headerText);
    setCustomFooter(selectedTemplate.footerText);
  }, [selectedTemplate, photos.length, isOpen]);

  // Preload initial photos + any photo explicitly assigned to a collage slot (even beyond 24)
  useEffect(() => {
    if (!isOpen || photos.length === 0) return;
    let cancelled = false;

    const toPreload = new Map<string, PhotoItem>();
    photos.slice(0, 36).forEach((p) => toPreload.set(p.id, p));
    slotPhotoIndexes.forEach((idx) => {
      const target = photos[idx];
      if (target) toPreload.set(target.id, target);
    });

    toPreload.forEach((p) => {
      if (loadedUrlsRef.current[p.id] === p.url) return;
      loadedUrlsRef.current[p.id] = p.url;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        setLoadedImages((prev) => ({ ...prev, [p.id]: img }));
      };
      img.onerror = () => {
        if (cancelled) return;
        delete loadedUrlsRef.current[p.id];
      };
      img.src = p.url;
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, photos, slotPhotoIndexes]);

  const filteredTemplates = useMemo(() => {
    return COLLAGE_TEMPLATES.filter((t) => {
      if (category !== 'Semua' && t.category !== category) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [category, search]);

  const drawCollageToCanvas = (canvas: HTMLCanvasElement, W: number, H: number, highlightSlot: number | null) => {
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, selectedTemplate.bgGradient[0]);
    bgGrad.addColorStop(1, selectedTemplate.bgGradient[1]);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Ornaments
    drawOrnaments(ctx, selectedTemplate, W, H);

    // Header title
    ctx.save();
    ctx.fillStyle = selectedTemplate.textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const headerFontSize = Math.round(Math.min(W, H) * 0.048);
    ctx.font = `italic 600 ${headerFontSize}px "Fraunces", Georgia, serif`;
    ctx.fillText(customHeader, W / 2, H * 0.072);
    ctx.restore();

    // Draw each photo slot with frame, pan, and scale
    selectedTemplate.slots.forEach((slot, idx) => {
      const sx = slot.x * W;
      const sy = slot.y * H;
      const sw = slot.w * W;
      const sh = slot.h * H;
      const adj = slotAdjustments[idx] || { offsetX: 0, offsetY: 0, scale: 1 };
      const photoIdx = slotPhotoIndexes[idx] ?? 0;
      const photo = photos[photoIdx];
      const img = photo ? loadedImages[photo.id] : undefined;

      ctx.save();
      ctx.translate(sx + sw / 2, sy + sh / 2);
      if (slot.rotateDeg) {
        ctx.rotate((slot.rotateDeg * Math.PI) / 180);
      }

      const pad = Math.round(Math.min(W, H) * 0.014);
      const bottomPad = slot.shape === 'polaroid' ? pad * 3.4 : pad;

      // Frame backdrop + soft shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.16)';
      ctx.shadowBlur = Math.max(10, W * 0.018);
      ctx.shadowOffsetY = Math.max(4, H * 0.006);
      ctx.fillStyle = selectedTemplate.frameColor;
      traceSlotPath(ctx, -sw / 2 - pad, -sh / 2 - pad, sw + pad * 2, sh + pad + bottomPad, slot.shape === 'polaroid' ? 'rect' : slot.shape);
      ctx.fill();
      ctx.restore();

      // Clip photo area
      ctx.save();
      traceSlotPath(ctx, -sw / 2, -sh / 2, sw, sh, slot.shape === 'polaroid' ? 'rect' : slot.shape);
      ctx.clip();

      if (img) {
        const imgAspect = img.naturalWidth / img.naturalHeight;
        const slotAspect = sw / sh;
        let drawW = sw;
        let drawH = sh;
        if (imgAspect > slotAspect) {
          drawH = sh * adj.scale;
          drawW = drawH * imgAspect;
        } else {
          drawW = sw * adj.scale;
          drawH = drawW / imgAspect;
        }
        const panX = (adj.offsetX / 100) * (sw * 0.45);
        const panY = (adj.offsetY / 100) * (sh * 0.45);
        ctx.drawImage(img, -drawW / 2 + panX, -drawH / 2 + panY, drawW, drawH);
      } else {
        ctx.fillStyle = '#e7e5e4';
        ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      }
      ctx.restore();

      // Active slot selection outline (preview only)
      if (highlightSlot === idx) {
        ctx.save();
        ctx.strokeStyle = '#4f46e5';
        ctx.lineWidth = Math.max(3, W * 0.004);
        ctx.setLineDash([10, 6]);
        traceSlotPath(ctx, -sw / 2, -sh / 2, sw, sh, slot.shape === 'polaroid' ? 'rect' : slot.shape);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    });

    // Footer text
    ctx.save();
    ctx.fillStyle = selectedTemplate.textColor;
    ctx.globalAlpha = 0.82;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const footerFontSize = Math.round(Math.min(W, H) * 0.024);
    ctx.font = `600 ${footerFontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(customFooter.toUpperCase(), W / 2, H * 0.935);
    ctx.restore();
  };

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    const previewMax = 760;
    const scale = Math.min(previewMax / exportSize.width, previewMax / exportSize.height);
    const pw = Math.round(exportSize.width * scale);
    const ph = Math.round(exportSize.height * scale);
    drawCollageToCanvas(canvasRef.current, pw, ph, activeSlot);
  }, [isOpen, selectedTemplate, exportSize, customHeader, customFooter, slotPhotoIndexes, slotAdjustments, loadedImages, activeSlot]);

  if (!isOpen) return null;

  const currentAdj = slotAdjustments[activeSlot] || { offsetX: 0, offsetY: 0, scale: 1 };

  const updateSlotAdj = (slotIdx: number, patch: Partial<SlotAdjustment>) => {
    setSlotAdjustments((prev) => {
      const next = [...prev];
      next[slotIdx] = { ...(next[slotIdx] || { offsetX: 0, offsetY: 0, scale: 1 }), ...patch };
      return next;
    });
  };

  const updateActiveSlotAdj = (patch: Partial<SlotAdjustment>) => {
    updateSlotAdj(activeSlot, patch);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    // Detect if user tapped a specific slot
    const hitIdx = selectedTemplate.slots.findIndex(
      (s) => nx >= s.x && nx <= s.x + s.w && ny >= s.y && ny <= s.y + s.h
    );
    const targetIdx = hitIdx >= 0 ? hitIdx : activeSlot;
    setActiveSlot(targetIdx);

    const adj = slotAdjustments[targetIdx] || { offsetX: 0, offsetY: 0, scale: 1 };
    draggingRef.current = {
      active: true,
      slotIdx: targetIdx,
      startX: e.clientX,
      startY: e.clientY,
      origX: adj.offsetX,
      origY: adj.offsetY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current.active) return;
    const dx = ((e.clientX - draggingRef.current.startX) / 140) * 100;
    const dy = ((e.clientY - draggingRef.current.startY) / 140) * 100;
    updateSlotAdj(draggingRef.current.slotIdx, {
      offsetX: Math.max(-100, Math.min(100, Math.round(draggingRef.current.origX + dx))),
      offsetY: Math.max(-100, Math.min(100, Math.round(draggingRef.current.origY + dy))),
    });
  };

  const handleCanvasPointerUp = () => {
    draggingRef.current.active = false;
  };

  const renderExportBlob = async (format: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob> => {
    const offscreen = document.createElement('canvas');
    drawCollageToCanvas(offscreen, exportSize.width, exportSize.height, null);
    return new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal merender kolase.'))),
        format,
        0.95
      );
    });
  };

  const handleDownload = async () => {
    try {
      const blob = await renderExportBlob('image/png');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `galerikamera-kolase-${selectedTemplate.id}-${exportSize.id}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      setNotice('Kolase resolusi tinggi berhasil diunduh!');
    } catch {
      setNotice('Gagal mengunduh kolase.');
    }
  };

  const handleDirectShare = async () => {
    try {
      const blob = await renderExportBlob('image/jpeg');
      const file = new File([blob], `galerikamera-kolase-${exportSize.id}.jpg`, { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${customHeader} — GALERI KAMERA`,
          text: 'Dibuat dengan Studio Kolase GALERI KAMERA',
          files: [file],
        });
        setNotice('Berhasil membuka menu berbagi!');
      } else {
        await handleDownload();
        setNotice('Perangkat ini mengunduh langsung gambar agar siap diunggah ke WA/IG/TikTok/FB.');
      }
    } catch {
      // user canceled
    }
  };

  const allowedToSave = canSave ?? Boolean(auth.adminToken);

  const handleSaveToAlbum = async () => {
    if (!allowedToSave) {
      onRequireAdmin();
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const blob = await renderExportBlob('image/jpeg');
      const fileName = `kolase-${selectedTemplate.id}.jpg`;
      const uploaded = await uploadImageBlob(blob, fileName, auth);
      let created = await createPhotoRecord(
        {
          albumId: targetAlbumId || null,
          title: `${customHeader || selectedTemplate.name} (Kolase)`,
          caption: `Template ${selectedTemplate.name} · ${exportSize.label}`,
          storageKey: uploaded.storageKey,
          width: exportSize.width,
          height: exportSize.height,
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
      setNotice(
        driveSynced
          ? 'Kolase disimpan ke album & Google Drive!'
          : 'Kolase berhasil disimpan ke album!'
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal menyimpan kolase.');
    } finally {
      setSaving(false);
    }
  };

  const handleShufflePhotos = () => {
    if (photos.length === 0) return;
    setSlotPhotoIndexes(
      selectedTemplate.slots.map(() => Math.floor(Math.random() * photos.length))
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Studio Kolase GALERI KAMERA"
      className="fixed inset-0 z-50 flex flex-col bg-stone-100 dark:bg-neutral-950 text-stone-900 dark:text-stone-100"
    >
      {/* Top Studio Header */}
      <div className="pt-safe border-b border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Studio Kolase"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 dark:hover:bg-neutral-800 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm sm:text-base font-bold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-pink-500 shrink-0" />
                Studio Kolase GALERI KAMERA
              </h2>
              <p className="hidden sm:block text-[11px] text-stone-500 dark:text-neutral-400 truncate">
                50 Template Romantis · Geser & Zoom Foto · Siap Cetak & Share Sosmed
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDirectShare}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-pink-600 hover:bg-pink-700 px-2.5 sm:px-3 text-xs font-semibold text-white"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share Sosmed</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:opacity-90 px-2.5 sm:px-3 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveToAlbum}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-2.5 sm:px-3 text-xs font-semibold text-white disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">Simpan</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Studio Body (Canvas-first on mobile with tabbed dock; 3-column on desktop) */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {/* Left: 50 Templates Picker */}
        <aside
          className={`order-3 lg:order-1 w-full lg:w-72 xl:w-80 border-t lg:border-t-0 lg:border-r border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex-col h-[34dvh] lg:h-auto pb-safe lg:pb-0 ${
            mobileTab === 'templates' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="p-2.5 sm:p-3 border-b border-stone-200 dark:border-neutral-800 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari 50 template romantis..."
                className="w-full h-9 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 pl-8 pr-3 text-xs focus:border-pink-400 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                    category === cat
                      ? 'bg-pink-600 text-white'
                      : 'bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-neutral-300 hover:bg-stone-200 dark:hover:bg-neutral-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-2 gap-2">
            {filteredTemplates.map((tpl) => {
              const active = tpl.id === selectedTemplate.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTemplate(tpl)}
                  className={`flex flex-col rounded-xl border p-2 text-left transition-all ${
                    active
                      ? 'border-pink-500 ring-2 ring-pink-500/25 bg-pink-50/40 dark:bg-pink-950/20'
                      : 'border-stone-200 dark:border-neutral-800 hover:border-pink-300'
                  }`}
                >
                  <div
                    className="h-11 sm:h-12 w-full rounded-lg border border-black/5 mb-1.5 flex items-center justify-center text-[10px] font-editorial font-semibold"
                    style={{
                      background: `linear-gradient(135deg, ${tpl.bgGradient[0]}, ${tpl.bgGradient[1]})`,
                      color: tpl.textColor,
                    }}
                  >
                    {tpl.slots.length} Foto
                  </div>
                  <span className="truncate text-[11px] font-semibold leading-tight">{tpl.name}</span>
                  <span className="truncate text-[10px] text-stone-400">{tpl.category}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Live Interactive Canvas */}
        <main className="order-1 lg:order-2 relative flex flex-1 min-h-0 flex-col items-center justify-center overflow-hidden p-3 sm:p-6 bg-stone-200/70 dark:bg-neutral-950">
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="max-h-full max-w-full rounded-xl shadow-2xl cursor-grab active:cursor-grabbing touch-none"
          />
          <p className="mt-2 text-[11px] text-stone-600 dark:text-neutral-400 text-center">
            Geser langsung di kanvas untuk mengatur Slot #{activeSlot + 1}
          </p>
          {notice && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white shadow">
              <Check className="w-3.5 h-3.5" />
              {notice}
            </div>
          )}
        </main>

        {/* Mobile Studio Tab Switcher */}
        <div className="order-2 lg:hidden grid grid-cols-3 border-t border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <button
            type="button"
            onClick={() => setMobileTab('templates')}
            className={`h-10 text-xs font-semibold border-b-2 transition-colors ${
              mobileTab === 'templates'
                ? 'border-pink-600 text-pink-600 dark:text-pink-400 bg-pink-50/40 dark:bg-pink-950/20'
                : 'border-transparent text-stone-600 dark:text-neutral-400'
            }`}
          >
            Template ({filteredTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('slots')}
            className={`h-10 text-xs font-semibold border-b-2 transition-colors ${
              mobileTab === 'slots'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/20'
                : 'border-transparent text-stone-600 dark:text-neutral-400'
            }`}
          >
            Atur Slot #{activeSlot + 1}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('style')}
            className={`h-10 text-xs font-semibold border-b-2 transition-colors ${
              mobileTab === 'style'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/20'
                : 'border-transparent text-stone-600 dark:text-neutral-400'
            }`}
          >
            Teks & Ukuran
          </button>
        </div>

        {/* Right: Position, Scale, Photo Picker & Print/Social Sizes */}
        <aside
          className={`order-3 w-full lg:w-72 xl:w-80 border-t lg:border-t-0 lg:border-l border-stone-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-y-auto p-3.5 space-y-4 h-[34dvh] lg:h-auto pb-safe lg:pb-4 ${
            mobileTab !== 'templates' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Active Slot Controls (Pan + Scale) */}
          <div
            className={`rounded-xl border border-stone-200 dark:border-neutral-800 bg-stone-50 dark:bg-neutral-950 p-3 space-y-2.5 ${
              mobileTab === 'slots' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5 text-indigo-500" />
                Atur Posisi & Ukuran (Slot {activeSlot + 1})
              </span>
              <button
                type="button"
                onClick={() => updateActiveSlotAdj({ offsetX: 0, offsetY: 0, scale: 1 })}
                className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            {/* Slot tabs */}
            <div className="flex items-center gap-1 flex-wrap">
              {selectedTemplate.slots.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSlot(idx)}
                  className={`h-8 rounded-lg px-2.5 text-[11px] font-semibold ${
                    activeSlot === idx
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-neutral-800 border border-stone-200 dark:border-neutral-700'
                  }`}
                >
                  Slot {idx + 1}
                </button>
              ))}
              <button
                type="button"
                onClick={handleShufflePhotos}
                className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg bg-pink-100 dark:bg-pink-950/60 px-2.5 text-[11px] font-medium text-pink-700 dark:text-pink-300"
              >
                <Shuffle className="w-3 h-3" />
                Acak
              </button>
            </div>

            <div>
              <div className="flex justify-between text-[11px] mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <ZoomIn className="w-3 h-3" /> Ukuran / Zoom
                </span>
                <span className="font-mono">{Math.round(currentAdj.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={100}
                max={260}
                value={Math.round(currentAdj.scale * 100)}
                onChange={(e) => updateActiveSlotAdj({ scale: Number(e.target.value) / 100 })}
                className="w-full accent-indigo-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span>Geser X</span>
                  <span className="font-mono">{currentAdj.offsetX}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={currentAdj.offsetX}
                  onChange={(e) => updateActiveSlotAdj({ offsetX: Number(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span>Geser Y</span>
                  <span className="font-mono">{currentAdj.offsetY}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={currentAdj.offsetY}
                  onChange={(e) => updateActiveSlotAdj({ offsetY: Number(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>

            {/* Pick Photo for Active Slot */}
            <div>
              <span className="block text-[11px] font-medium mb-1.5 flex items-center gap-1">
                <ImagePlus className="w-3 h-3" /> Ganti Foto untuk Slot {activeSlot + 1}:
              </span>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {photos.map((p, idx) => {
                  const isAssigned = slotPhotoIndexes[activeSlot] === idx;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSlotPhotoIndexes((prev) => {
                          const next = [...prev];
                          next[activeSlot] = idx;
                          return next;
                        })
                      }
                      className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 ${
                        isAssigned ? 'border-indigo-500 ring-2 ring-indigo-500/30' : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={p.thumbUrl || p.url}
                        alt={p.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Export Size Picker & Custom Texts */}
          <div className={`space-y-4 ${mobileTab === 'style' ? 'block' : 'hidden lg:block'}`}>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Ukuran Cetak & Media Sosial</label>
              <div className="grid grid-cols-2 gap-1.5">
                {COLLAGE_EXPORT_SIZES.map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => setExportSize(sz)}
                    className={`rounded-xl border p-2 text-left transition-colors ${
                      exportSize.id === sz.id
                        ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300'
                        : 'border-stone-200 dark:border-neutral-800 hover:bg-stone-50 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <div className="text-[11px] font-semibold truncate">{sz.label}</div>
                    <div className="text-[10px] opacity-70 truncate">{sz.sublabel}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Judul Atas</label>
                <input
                  type="text"
                  value={customHeader}
                  onChange={(e) => setCustomHeader(e.target.value)}
                  maxLength={40}
                  className="w-full h-10 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Teks Bawah</label>
                <input
                  type="text"
                  value={customFooter}
                  onChange={(e) => setCustomFooter(e.target.value)}
                  maxLength={40}
                  className="w-full h-10 rounded-xl border border-stone-200 dark:border-neutral-700 bg-stone-50 dark:bg-neutral-950 px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Album Simpan (Ketik &amp; Enter)</label>
                <SearchableAlbumSelect
                  albums={allAlbums}
                  value={targetAlbumId}
                  onChange={setTargetAlbumId}
                  variant="compact"
                  rootLabel="Galeri Utama"
                  ariaLabel="Pilih album simpan kolase"
                />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
