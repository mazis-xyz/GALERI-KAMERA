import type { ExifMetadata } from '../types/gallery';

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    const code = view.getUint8(offset + i);
    if (code === 0) break;
    if (code >= 32 && code <= 126) out += String.fromCharCode(code);
  }
  return out.trim();
}

function parseExifDate(raw: string): string | undefined {
  // EXIF format: "YYYY:MM:DD HH:MM:SS"
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? undefined : new Date(ts).toISOString();
}

export async function parseExifFromBlob(blob: Blob): Promise<ExifMetadata | null> {
  if (!blob.type.includes('jpeg') && !blob.type.includes('jpg')) {
    return null;
  }
  try {
    const slice = blob.slice(0, 128 * 1024);
    const buf = await slice.arrayBuffer();
    const view = new DataView(buf);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return null;

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffe1) {
        const size = view.getUint16(offset, false);
        if (offset + size > view.byteLength) break;
        if (readAscii(view, offset + 2, 4) === 'Exif') {
          const tiffStart = offset + 8;
          const littleEndian = view.getUint16(tiffStart, false) === 0x4949;
          if (!littleEndian && view.getUint16(tiffStart, false) !== 0x4d4d) return null;

          const getU16 = (pos: number) => view.getUint16(pos, littleEndian);
          const getU32 = (pos: number) => view.getUint32(pos, littleEndian);
          const readValOffset = (entryOffset: number, count: number, typeSize: number) => {
            const total = count * typeSize;
            return total <= 4 ? entryOffset + 8 : tiffStart + getU32(entryOffset + 8);
          };

          const readRational = (pos: number): number | undefined => {
            if (pos + 8 > view.byteLength) return undefined;
            const num = getU32(pos);
            const den = getU32(pos + 4);
            if (!den) return undefined;
            return num / den;
          };

          const exif: ExifMetadata = {};
          const firstIfdOffset = tiffStart + getU32(tiffStart + 4);
          let exifIfdOffset: number | null = null;

          if (firstIfdOffset + 2 <= view.byteLength) {
            const count = getU16(firstIfdOffset);
            for (let i = 0; i < count; i++) {
              const entry = firstIfdOffset + 2 + i * 12;
              if (entry + 12 > view.byteLength) break;
              const tag = getU16(entry);
              const valCount = getU32(entry + 4);
              if (tag === 0x010f) {
                const pos = readValOffset(entry, valCount, 1);
                if (pos + valCount <= view.byteLength) exif.make = readAscii(view, pos, valCount);
              } else if (tag === 0x0110) {
                const pos = readValOffset(entry, valCount, 1);
                if (pos + valCount <= view.byteLength) exif.model = readAscii(view, pos, valCount);
              } else if (tag === 0x8769) {
                exifIfdOffset = tiffStart + getU32(entry + 8);
              }
            }
          }

          if (exifIfdOffset && exifIfdOffset + 2 <= view.byteLength) {
            const count = getU16(exifIfdOffset);
            for (let i = 0; i < count; i++) {
              const entry = exifIfdOffset + 2 + i * 12;
              if (entry + 12 > view.byteLength) break;
              const tag = getU16(entry);
              const type = getU16(entry + 2);
              const valCount = getU32(entry + 4);

              if (tag === 0x9003) {
                const pos = readValOffset(entry, valCount, 1);
                if (pos + valCount <= view.byteLength) {
                  const parsed = parseExifDate(readAscii(view, pos, valCount));
                  if (parsed) exif.dateTimeOriginal = parsed;
                }
              } else if (tag === 0x829a) {
                const pos = readValOffset(entry, valCount, 8);
                const val = readRational(pos);
                if (val && val > 0) {
                  exif.exposureTime = val < 1 ? `1/${Math.round(1 / val)}s` : `${val.toFixed(1)}s`;
                }
              } else if (tag === 0x829d) {
                const pos = readValOffset(entry, valCount, 8);
                const val = readRational(pos);
                if (val && val > 0) exif.fNumber = Number(val.toFixed(1));
              } else if (tag === 0x8827) {
                if (type === 3) {
                  const isoVal = getU16(entry + 8);
                  if (isoVal > 0) exif.iso = isoVal;
                }
              } else if (tag === 0x920a) {
                const pos = readValOffset(entry, valCount, 8);
                const val = readRational(pos);
                if (val && val > 0) exif.focalLength = Math.round(val);
              }
            }
          }

          return Object.keys(exif).length > 0 ? exif : null;
        }
        offset += size;
      } else if ((marker & 0xff00) !== 0xff00) {
        break;
      } else {
        if (offset + 2 > view.byteLength) break;
        const len = view.getUint16(offset, false);
        offset += len;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface ProcessedMediaResult {
  uploadBlob: Blob;
  thumbBlob: Blob | null;
  width: number;
  height: number;
  mediaType: 'image' | 'video';
  exif: ExifMetadata | null;
}

function renderCanvasThumbnail(
  source: HTMLImageElement | HTMLVideoElement,
  naturalW: number,
  naturalH: number,
  maxEdge: number,
  quality: number
): Promise<Blob | null> {
  const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return new Promise((resolve) => {
    canvas.toBlob(
      (b) => {
        if (b) {
          resolve(b);
        } else {
          canvas.toBlob((jpg) => resolve(jpg), 'image/jpeg', quality);
        }
      },
      'image/webp',
      quality
    );
  });
}

export async function processMediaBeforeUpload(
  file: Blob,
  options?: { compressLargeImages?: boolean }
): Promise<ProcessedMediaResult> {
  const isVideo = file.type.startsWith('video/');
  if (isVideo) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const finish = (w: number, h: number, thumbBlob: Blob | null) => {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        resolve({
          uploadBlob: file,
          thumbBlob,
          width: w || 1280,
          height: h || 720,
          mediaType: 'video',
          exif: null,
        });
      };

      video.onloadeddata = () => {
        video.currentTime = Math.min(0.6, (video.duration || 1) * 0.2);
      };
      video.onseeked = async () => {
        const w = video.videoWidth || 1280;
        const h = video.videoHeight || 720;
        const thumb = await renderCanvasThumbnail(video, w, h, 520, 0.82).catch(() => null);
        finish(w, h, thumb);
      };
      video.onerror = () => finish(1280, 720, null);
      window.setTimeout(() => {
        finish(video.videoWidth || 1280, video.videoHeight || 720, null);
      }, 3500);
      video.src = url;
    });
  }

  const exif = await parseExifFromBlob(file);

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      const w = img.naturalWidth || 1200;
      const h = img.naturalHeight || 900;
      const thumbBlob = await renderCanvasThumbnail(img, w, h, 520, 0.82).catch(() => null);

      let uploadBlob = file;
      const isGif = file.type === 'image/gif';
      if (
        options?.compressLargeImages &&
        !isGif &&
        (Math.max(w, h) > 2560 || file.size > 3.5 * 1024 * 1024)
      ) {
        const compressed = await renderCanvasThumbnail(img, w, h, 2560, 0.9).catch(() => null);
        if (compressed && compressed.size < file.size) {
          uploadBlob = compressed;
        }
      }

      URL.revokeObjectURL(url);
      resolve({
        uploadBlob,
        thumbBlob,
        width: w,
        height: h,
        mediaType: 'image',
        exif,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({
        uploadBlob: file,
        thumbBlob: null,
        width: 1200,
        height: 900,
        mediaType: 'image',
        exif,
      });
    };
    img.src = url;
  });
}
