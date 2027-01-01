import { convertVideo } from '@/lib/convert-video';

const PICTURE = /^image\/(jpeg|png|webp|gif|avif)$/, VIDEO = /^video\/(mp4|webm|ogg|quicktime)$/;
/** The computer does not always know what a file is. Then its name tells. */
const PICTURE_NAME = /\.(jpe?g|jfif|png|webp|gif|avif|bmp|svg|ico|tiff?|heic|heif)$/i, VIDEO_NAME = /\.(mp4|m4v|mov|webm|ogv|mkv|avi|wmv|flv|3gp|3g2|mpe?g|mts|m2ts)$/i;

export const kindOf = (file: File) => file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : PICTURE_NAME.test(file.name) ? 'image' : VIDEO_NAME.test(file.name) ? 'video' : null;

/** If this browser shows the picture of the video. Of an MP4 recorded in H.265, many only play the sound. */
async function opens(file: File) {
  const video = document.createElement('video');
  let url = '';
  try {
    url = URL.createObjectURL(file);
    return await new Promise<boolean>(resolve => {
      video.muted = true; video.preload = 'auto';
      video.onloadedmetadata = () => { if (!video.videoWidth) resolve(false); };
      video.onloadeddata = () => resolve(!!video.videoWidth);
      video.onerror = () => resolve(false);
      // Without an answer there is no reason to change the file.
      setTimeout(() => resolve(true), 8000); video.src = url;
    });
  } catch { return true; } finally { if (url) { video.onerror = null; video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); } }
}

/** Draws again, in a format that every browser opens, an image that this one can open. */
async function redraw(file: File) {
  const url = URL.createObjectURL(/\.svg$/i.test(file.name) && !file.type ? new Blob([file], { type: 'image/svg+xml' }) : file);
  try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement('canvas'), width = image.naturalWidth || 1200, height = image.naturalHeight || 800;
    // A drawing made of lines has no size of its own, and would look blurred if it stayed small.
    const scale = /svg/i.test(file.type + file.name) ? Math.max(1, 1600 / Math.max(width, height)) : 1;
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .92));
    if (!blob) throw new Error();
    return new File([blob], file.name.replace(/\.\w+$/, '') + (blob.type === 'image/webp' ? '.webp' : '.png'), { type: blob.type });
  } catch { throw new Error('este navegador não abre esse tipo de imagem. Salve como JPG ou PNG e tente de novo.'); } finally { URL.revokeObjectURL(url); }
}

/** The file as it can be shown everywhere: the same one, or converted when needed. */
export async function prepare(file: File, onConvert: (percent: number) => void, signal?: AbortSignal) {
  if (kindOf(file) === 'image') return PICTURE.test(file.type) ? file : redraw(file);
  if ((VIDEO.test(file.type) || /\.(mp4|m4v|mov)$/i.test(file.name)) && await opens(file)) return VIDEO.test(file.type) ? file : new File([file], file.name, { type: 'video/mp4' });
  onConvert(0);
  return convertVideo(file, file.name, onConvert, signal);
}

/** The address of what was dragged from another page, for when its file does not come along. */
export function draggedAddress(data: DataTransfer) {
  const page = new DOMParser().parseFromString(data.getData('text/html'), 'text/html');
  return page.querySelector('img[src],video[src],source[src]')?.getAttribute('src') || data.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#')) || '';
}
/** The file at an address, if the site it comes from allows it. */
export async function fileAt(address: string) {
  const answer = await fetch(address), blob = await answer.blob();
  if (!answer.ok || !/^(image|video)\//.test(blob.type)) throw new Error();
  return new File([blob], /^https?:/.test(address) && new URL(address).pathname.split('/').pop() || `imagem.${blob.type.split('/')[1].split('+')[0]}`, { type: blob.type });
}
