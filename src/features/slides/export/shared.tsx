import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { StaticPage } from '../elements';
import { pageBackground, themeOf } from '../theme';
import { nodesOn, pageBox, pagesOf, type SlideData } from '../types';

export type ExportPage = { box: ReturnType<typeof pageBox>; background: string; element: ReactElement; index: number };

/** Every page that has something to show, in presentation order. */
export function exportPages(data: SlideData): ExportPage[] {
  const pages = pagesOf(data);
  return pages.flatMap((page, index) => {
    const nodes = nodesOn(data.nodes, page.id);
    // An empty free panel next to real slides is leftover space, not a slide.
    if (page.free && !nodes.length && pages.length > 1) return [];
    const background = pageBackground(page, data);
    const number = data.showNumbers && !page.free ? { value: index + 1, color: themeOf(data.theme).muted } : undefined;
    return [{ index, background, box: pageBox(page, nodes), element: <StaticPage page={page} nodes={nodes} background={background} number={number} /> }];
  });
}
/** Render outside of the visible page and hand back plain DOM. */
export function mount(element: ReactElement) {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(element));
  return { host, unmount: () => root.unmount() };
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const fileName = (title: string) => title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80).toLowerCase() || 'apresentacao';

export async function toDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:')) return src;
  const response = await fetch(src, { mode: 'cors', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Imagem indisponível'));
    image.src = src;
  });
}
