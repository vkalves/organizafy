import { APART, boundsOf, boxOf } from './groups';
import { drawingNode, type SlideItem, type SlideNode } from './types';

type OldPage = { id: string; free?: boolean; width: number; height: number; background?: string };
/** Presentations saved by other versions open on the free panel, with everything that was in them. */
export function openData<T extends { nodes: SlideNode[]; background?: string }>(source: T): T {
  if (!['pages', 'scenes', 'last'].some(key => key in source)) return source;
  const { pages, scenes: _scenes, last: _last, ...data } = source as T & { pages?: OldPage[]; scenes?: unknown; last?: unknown };
  if (!Array.isArray(pages) || !pages.length) return data as unknown as T;
  // Separate slides become things side by side.
  const nodes: SlideNode[] = [];
  let x = 0;
  for (const page of pages) {
    const items = source.nodes.filter(n => ((n.data as { page?: string }).page ?? 'board') === page.id);
    if (!items.length) continue;
    const box = page.free ? boundsOf(items.map(boxOf))! : { x: 0, y: 0, width: page.width, height: page.height };
    if (!page.free && page.background) nodes.push({ id: `fundo-${page.id}`, type: 'slide', position: { x, y: -box.height / 2 }, style: { width: box.width, height: box.height }, zIndex: -10000, data: { kind: 'shape', shape: 'rect', color: 'transparent', background: page.background, fontSize: 24 } });
    for (const item of items) {
      const place = boxOf(item), position = { x: x + item.position.x - box.x, y: item.position.y - box.y - box.height / 2 };
      const { page: _page, ...old } = item.data as SlideItem & { page?: string; list?: string; placeholder?: string };
      if (old.kind === 'shape' && (old.shape === 'arrow' || old.shape === 'line')) {
        const width = Math.max(3, old.strokeWidth ?? 6), tip = { x: position.x + place.width, y: position.y + place.height / 2 }, size = width * 3;
        const line = [[{ x: position.x, y: tip.y }, tip], ...(old.shape === 'arrow' ? [[{ x: tip.x - size, y: tip.y - size * .8 }, tip], [{ x: tip.x - size, y: tip.y + size * .8 }, tip]] : [])];
        nodes.push({ ...drawingNode(line, old.color, width), id: item.id, zIndex: item.zIndex });
      }
      else if (old.kind !== 'image' || old.src) nodes.push({ ...item, position, data: old.kind === 'text' ? { ...old, tight: true, ...(old.list && { text: old.text?.split('\n').map((line, i) => line.trim() ? `${old.list === 'number' ? `${i + 1}.` : '•'} ${line}` : line).join('\n') }) } : old });
    }
    x += box.width + APART;
  }
  return { ...data, nodes, viewport: { x: 0, y: 0, zoom: 1 } } as unknown as T;
}
