import { boxOf } from './scenes';
import type { SlideNode } from './types';

/** Put the selected elements in a grid. Fixed gaps avoid overlap even when they were stacked. */
export function gridNodes(nodes: SlideNode[], gap = 40): SlideNode[] {
  const items = nodes.filter(node => node.selected);
  if (items.length < 2) return nodes;
  const columns = Math.ceil(Math.sqrt(items.length));
  const widths = Array.from({ length: columns }, () => 0);
  const heights: number[] = [];
  items.forEach((node, i) => {
    const col = i % columns, row = Math.floor(i / columns), box = boxOf(node);
    widths[col] = Math.max(widths[col], box.width);
    heights[row] = Math.max(heights[row] || 0, box.height);
  });
  const left = Math.min(...items.map(n => n.position.x)), top = Math.min(...items.map(n => n.position.y));
  const before = (sizes: number[], count: number) => sizes.slice(0, count).reduce((sum, size) => sum + size + gap, 0);
  const positions = new Map(items.map((node, i) => [node.id, { x: left + before(widths, i % columns), y: top + before(heights, Math.floor(i / columns)) }]));
  return nodes.map(node => positions.has(node.id) ? { ...node, position: positions.get(node.id)! } : node);
}
