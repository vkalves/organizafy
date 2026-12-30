import { describe, expect, it } from 'vitest';
import { gridNodes } from './layout';
import type { SlideNode } from './types';
const nodes: SlideNode[] = [
  { id: 'a', type: 'slide', position: { x: -90, y: 100 }, style: { width: 120, height: 200 }, data: { kind: 'image', color: '#fff', background: 'transparent', fontSize: 24 } },
  { id: 'b', type: 'slide', position: { x: 700, y: -200 }, style: { width: 400, height: 100 }, data: { kind: 'text', color: '#fff', background: 'transparent', fontSize: 24 } },
];
describe('arranging in a grid', () => {
  it('keeps unselected elements untouched and uses the tallest one in each row', () => {
    const items = [...[...nodes, { ...nodes[0], id: 'c' }, { ...nodes[1], id: 'd' }].map(n => ({ ...n, selected: true })), { ...nodes[0], id: 'untouched' }];
    const result = gridNodes(items);
    expect(result[2].position.y - result[0].position.y).toBe(240);
    expect(result[1].position.x - result[0].position.x).toBe(160);
    expect(result[3].position.x).toBe(result[1].position.x);
    expect(result[4]).toBe(items[4]);
    expect(items[0].position.x).toBe(-90);
  });
  it('does not move a single selection or an empty board', () => {
    expect(gridNodes([])).toEqual([]);
    const items = nodes.map((n, i) => ({ ...n, selected: i === 0 }));
    expect(gridNodes(items)).toBe(items);
  });
});
