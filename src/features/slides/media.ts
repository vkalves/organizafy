import type { SlideItem } from './types';

const limit = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<null>(resolve => setTimeout(() => resolve(null), ms))]);
/** Real size of an image or video, so it enters the panel in its final shape. Null when unknown. */
export async function mediaDimensions(kind: 'image' | 'video', source: File | string) {
  let url = '';
  try {
    url = typeof source === 'string' ? source : URL.createObjectURL(source);
    return await limit(new Promise<{ width: number; height: number } | null>(resolve => {
      const done = (width: number, height: number) => resolve(width > 0 && height > 0 ? { width, height } : null);
      if (kind === 'image') { const image = new Image(); image.onload = () => done(image.naturalWidth, image.naturalHeight); image.onerror = () => resolve(null); image.src = url; }
      else { const video = document.createElement('video'); video.preload = 'metadata'; video.onloadedmetadata = () => done(video.videoWidth, video.videoHeight); video.onerror = () => resolve(null); video.src = url; }
    }), 5000);
  } catch { return null; }
  finally { if (url && typeof source !== 'string') URL.revokeObjectURL(url); }
}
/** A comfortable size on screen: big enough to see, small enough to leave room for something beside it. */
export function mediaBox(size: { width: number; height: number } | null): { width: number; height: number; data: Partial<SlideItem> } {
  if (!size) return { width: 760, height: 480, data: {} };
  const scale = Math.min(860 / size.width, 600 / size.height, 1.6);
  return { width: size.width * scale, height: size.height * scale, data: { naturalWidth: size.width, naturalHeight: size.height } };
}
