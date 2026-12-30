import { APART, boundsOf, boxOf, centerOf, findGroups, GAP, linesOf, widen } from './groups';
import type { SlideNode } from './types';

export type Arrangement = 'row' | 'column' | 'grid' | 'apart';
/** Side by side, one below the other, in a grid or far from each other, in the order they are read. If they need more room, what comes after them gives it. */
export function arrange(nodes: SlideNode[], ids: Set<string>, mode: Arrangement): SlideNode[] {
  const items = nodes.filter(n => ids.has(n.id)), old = boundsOf(items.map(boxOf));
  if (!old || items.length < 2) return nodes;
  const sorted = linesOf(items.map(node => ({ node, box: boxOf(node) }))).flat().map(i => i.node);
  const columns = mode === 'column' ? 1 : mode === 'grid' ? Math.ceil(Math.sqrt(items.length)) : items.length, gap = { row: GAP, column: 48, grid: 40, apart: APART }[mode];
  const widths: number[] = [], heights: number[] = [];
  sorted.map(boxOf).forEach((box, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    widths[column] = Math.max(widths[column] ?? 0, box.width); heights[row] = Math.max(heights[row] ?? 0, box.height);
  });
  const before = (sizes: number[], count: number) => sizes.slice(0, count).reduce((sum, size) => sum + size + gap, 0);
  const width = before(widths, columns) - gap, height = before(heights, heights.length) - gap;
  const left = width > old.width ? old.x : centerOf(old).x - width / 2, top = centerOf(old).y - height / 2;
  const places = new Map(sorted.map((node, i) => {
    const column = i % columns, row = Math.floor(i / columns), box = boxOf(node);
    return [node.id, { x: left + before(widths, column) + (widths[column] - box.width) / 2, y: top + before(heights, row) + (heights[row] - box.height) / 2 }];
  }));
  return widen(nodes.map(n => places.has(n.id) ? { ...n, position: places.get(n.id)! } : n), findGroups(nodes), ids, old.x + old.width, left + width);
}
