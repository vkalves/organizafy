import type { SlideData } from '../types';
import { exportPages, mount } from './shared';

/** Opens the browser's print dialog with one slide per page ("Salvar como PDF"). */
export async function exportPdf(title: string, data: SlideData) {
  const pages = exportPages(data);
  if (!pages.length) throw new Error('Adicione um slide antes de exportar.');
  // One paper size for the whole file: the first slide decides and the others are fitted.
  const { width, height } = pages[0].box;
  const scale = 1280 / Math.max(width, height);
  const paper = { width: Math.round(width * scale), height: Math.round(height * scale) };
  const host = document.createElement('div');
  host.className = 'slides-print';
  const cleanups = pages.map(({ box, background, element }) => {
    const { host: slide, unmount } = mount(element);
    const fit = Math.min(paper.width / box.width, paper.height / box.height);
    const sheet = document.createElement('div');
    sheet.className = 'slides-print-page';
    Object.assign(sheet.style, { width: `${paper.width}px`, height: `${paper.height}px`, background });
    Object.assign(slide.style, { position: 'absolute', width: `${box.width}px`, height: `${box.height}px`, transformOrigin: '0 0', left: `${(paper.width - box.width * fit) / 2}px`, top: `${(paper.height - box.height * fit) / 2}px`, transform: `scale(${fit})` });
    sheet.appendChild(slide);
    host.appendChild(sheet);
    return unmount;
  });
  const style = document.createElement('style');
  style.textContent = `.slides-print{display:none}@page{size:${paper.width}px ${paper.height}px;margin:0}@media print{html,body{margin:0!important;padding:0!important;background:none!important;min-height:0!important;height:auto!important;overflow:visible!important}body>*:not(.slides-print){display:none!important}.slides-print{display:block}.slides-print-page{position:relative;overflow:hidden;break-after:page;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}.slides-print-page:last-child{break-after:auto}}`;
  document.head.appendChild(style);
  document.body.appendChild(host);
  await Promise.all([document.fonts?.ready, ...Array.from(host.querySelectorAll('img')).map(img => img.complete ? null : new Promise(resolve => { img.onload = img.onerror = resolve; window.setTimeout(resolve, 15_000); }))]);
  const before = document.title;
  document.title = title;
  const cleanup = () => { document.title = before; host.remove(); style.remove(); cleanups.forEach(unmount => unmount()); };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
}
