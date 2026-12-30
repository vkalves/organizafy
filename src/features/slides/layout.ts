import { boundsOf, boxOf, centerOf, contentsOf, ELEMENT_GAP, fill, insideOf, SCREEN, shift, type Board } from './scenes';
import type { SlideNode } from './types';

export type Arrangement = 'row' | 'column' | 'grid';
/** These elements side by side, one below the other or in a grid, around the point they were around, without overlapping. */
export function arranged(items: SlideNode[], mode: Arrangement): SlideNode[] {
  const bounds = boundsOf(items.map(boxOf));
  if (!bounds || items.length < 2) return items;
  const axis = mode === 'column' ? 'y' : 'x', sorted = mode === 'grid' ? items : [...items].sort((a, b) => a.position[axis] - b.position[axis]);
  const columns = mode === 'row' ? items.length : mode === 'column' ? 1 : Math.ceil(Math.sqrt(items.length));
  const widths: number[] = [], heights: number[] = [];
  sorted.map(boxOf).forEach((box, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    widths[column] = Math.max(widths[column] ?? 0, box.width); heights[row] = Math.max(heights[row] ?? 0, box.height);
  });
  const sum = (sizes: number[]) => sizes.reduce((all, size) => all + size, 0);
  // Close together only when they would not fit on the screen.
  const gap = mode === 'grid' ? 40 : mode === 'column' ? 48 : [ELEMENT_GAP, ELEMENT_GAP / 2].find(g => sum(widths) + g * (columns - 1) <= SCREEN.width * .94) ?? ELEMENT_GAP / 4;
  const middle = centerOf(bounds), left = middle.x - (sum(widths) + gap * (widths.length - 1)) / 2, top = middle.y - (sum(heights) + gap * (heights.length - 1)) / 2;
  const places = new Map(sorted.map((node, i) => {
    const column = i % columns, row = Math.floor(i / columns), { width, height } = boxOf(node);
    return [node.id, { x: left + sum(widths.slice(0, column)) + gap * column + (widths[column] - width) / 2, y: top + sum(heights.slice(0, row)) + gap * row + (heights[row] - height) / 2 }];
  }));
  return items.map(n => ({ ...n, position: places.get(n.id)! }));
}
/** Arrange some elements of a scene. When they are all it has, they also go to its middle. */
export function arrange(board: Board, ids: Set<string>, mode: Arrangement): Board {
  const index = contentsOf(board).findIndex(list => list.some(n => ids.has(n.id)));
  if (index < 0) return board;
  const inside = insideOf(board, index), chosen = arranged(inside.filter(n => ids.has(n.id)), mode), bounds = boundsOf(chosen.map(boxOf))!;
  if (chosen.length < 2) return board;
  const { x, y } = chosen.length === inside.length ? centerOf(bounds) : { x: 0, y: 0 }, moved = new Map(chosen.map(n => [n.id, shift(n, -x, -y)]));
  return fill(board, index, inside.map(n => moved.get(n.id) ?? n), [...moved.values()]);
}
