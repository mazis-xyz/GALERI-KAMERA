import type { PhotoItem } from '../types/gallery';

function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9\s._-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 64) || 'foto'
  );
}

function extensionFromMime(mime: string, fallbackUrl: string, mediaType?: 'image' | 'video'): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4')) return '.mp4';
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('quicktime')) return '.mov';
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('gif')) return '.gif';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  const match = fallbackUrl.match(/\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)(?:\?|$)/i);
  if (match) return `.${match[1].toLowerCase()}`;
  return mediaType === 'video' ? '.mp4' : '.jpg';
}

export async function downloadPhotosAsZip(
  photos: PhotoItem[],
  onProgress?: (completed: number, total: number) => void
): Promise<{ added: number; failed: number }> {
  if (photos.length === 0) return { added: 0, failed: 0 };
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const usedNames = new Map<string, number>();
  let added = 0;
  let failed = 0;

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    try {
      const response = await fetch(photo.url);
      if (!response.ok) {
        failed++;
        onProgress?.(i + 1, photos.length);
        continue;
      }
      const blob = await response.blob();
      const ext = extensionFromMime(blob.type || photo.mimeType || '', photo.url, photo.mediaType);
      const base = sanitizeFileName(photo.title || `media-${i + 1}`);
      const count = usedNames.get(base) || 0;
      usedNames.set(base, count + 1);
      const finalName = count === 0 ? `${base}${ext}` : `${base}-${count + 1}${ext}`;
      zip.file(finalName, blob);
      added++;
    } catch {
      failed++;
    }
    onProgress?.(i + 1, photos.length);
  }

  if (added === 0) {
    throw new Error('Tidak ada berkas yang berhasil diunduh untuk arsip ZIP.');
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  const objectUrl = URL.createObjectURL(zipBlob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `galerikamera-pilihan-${dateTag}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
  return { added, failed };
}
