import type { SlideData } from '../types';
import { download, exportPages, fileName, loadImage, mount, toDataUrl, type ExportPage } from './shared';

let fonts: Promise<string> | null = null;
// An SVG image cannot load outside files, so the fonts travel inside of it.
const fontCss = () => fonts ??= Promise.all([['Inter', '/hotfy/inter.woff2', '100 900'], ['Sora', '/hotfy/sora.woff2', '100 800']].map(async ([family, url, weight]) => `@font-face{font-family:${family};src:url(${await toDataUrl(url)}) format('woff2');font-weight:${weight}}`)).then(css => css.join('')).catch(() => { fonts = null; return ''; });

async function pageToPng({ box, element }: ExportPage, missing: Set<string>): Promise<Blob> {
  const { host, unmount } = mount(element);
  try {
    await Promise.all(Array.from(host.querySelectorAll('img')).map(async img => {
      try { img.src = await toDataUrl(img.getAttribute('src') || ''); img.removeAttribute('loading'); }
      catch { missing.add(img.getAttribute('src') || ''); img.remove(); }
    }));
    // Wide free panels shrink and small slides grow to a sharp 1920 px on the longest side.
    const scale = Math.max(1920 / Math.max(box.width, box.height), Math.min(1, 1080 / Math.min(box.width, box.height)));
    const width = Math.round(box.width * scale), height = Math.round(box.height * scale);
    const markup = Array.from(host.childNodes).map(node => new XMLSerializer().serializeToString(node)).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${box.width} ${box.height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${await fontCss()}*{box-sizing:border-box}</style>${markup}</div></foreignObject></svg>`;
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    await image.decode?.().catch(() => undefined);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem.')), 'image/png'));
  } finally { unmount(); }
}
/** One slide becomes a PNG; the whole presentation becomes a ZIP. Returns how many pictures were unavailable. */
export async function exportPng(title: string, data: SlideData, only?: number) {
  const pages = exportPages(data).filter(page => only === undefined || page.index === only);
  if (!pages.length) throw new Error('Adicione um slide antes de exportar.');
  const missing = new Set<string>();
  if (pages.length === 1) { download(await pageToPng(pages[0], missing), `${fileName(title)}-${pages[0].index + 1}.png`); return missing.size; }
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const page of pages) zip.file(`${fileName(title)}-${String(page.index + 1).padStart(2, '0')}.png`, await pageToPng(page, missing));
  download(await zip.generateAsync({ type: 'blob' }), `${fileName(title)}.zip`);
  return missing.size;
}
