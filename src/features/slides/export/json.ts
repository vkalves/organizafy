import type { SlideData } from '../types';
import { download, fileName } from './shared';

/** A file that "Importar" reads back. Storage paths belong to the account and stay out. */
export function toSlideFile(title: string, data: SlideData) {
  return JSON.stringify({ title, data: { ...data, nodes: data.nodes.map(({ id, type, position, style, width, height, zIndex, data: { storagePath: _path, ...item } }) => ({ id, type, position, style: { width: width || Number(style?.width) || 420, height: height || Number(style?.height) || 260 }, zIndex, data: item })) } }, null, 2);
}
export const exportJson = (title: string, data: SlideData) => download(new Blob([toSlideFile(title, data)], { type: 'application/json' }), `${fileName(title)}.json`);
