import { describe, expect, it } from 'vitest';
import { APART, boxOf, findGroups, GAP } from './groups';
import { arrange } from './layout';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width: number, height: number): SlideNode => ({ id, type: 'slide', position: { x, y }, width, height, style: { width, height }, data: { kind: 'image', color: '#fff', background: 'transparent', fontSize: 24 } });
const all = (nodes: SlideNode[]) => new Set(nodes.map(n => n.id));
const centers = (nodes: SlideNode[], axis: 'x' | 'y') => nodes.map(n => { const b = boxOf(n); return axis === 'x' ? b.x + b.width / 2 : b.y + b.height / 2; });

describe('arranging what is selected', () => {
  it('puts things side by side on the same line, in the order they are read', () => {
    const items = [node('c', 800, 900, 300, 300), node('b', 700, 50, 200, 100), node('a', 0, 0, 600, 300)], next = arrange(items, all(items), 'row');
    const [c, b, a] = next.map(boxOf);
    expect(b.x - a.x - a.width).toBe(GAP); expect(c.x - b.x - b.width).toBe(GAP);
    expect(new Set(centers(next, 'y')).size).toBe(1);
  });
  it('puts things one below the other, centered', () => {
    const items = [node('a', 0, 500, 600, 300), node('b', 700, 0, 200, 100)], next = arrange(items, all(items), 'column'), [a, b] = next.map(boxOf);
    expect(a.y - b.y - b.height).toBe(48);
    expect(new Set(centers(next, 'x')).size).toBe(1);
  });
  it('never changes the order, whatever the sizes are', () => {
    let items = [node('a', 0, 100, 600, 300), node('b', 760, 0, 200, 500), node('c', 1120, 150, 900, 200), node('d', 2180, 200, 100, 100)];
    const order = (nodes: SlideNode[], axis: 'x' | 'y') => { const at = centers(nodes, axis); return nodes.map((n, i) => ({ id: n.id, at: at[i] })).sort((p, q) => p.at - q.at).map(n => n.id).join(''); };
    for (const mode of ['column', 'row', 'grid', 'row', 'apart', 'column', 'grid', 'apart', 'row'] as const) {
      items = arrange(items, all(items), mode);
      if (mode !== 'grid') expect(order(items, mode === 'column' ? 'y' : 'x')).toBe('abcd');
    }
  });
  it('makes a grid without overlap, even from a pile', () => {
    const items = Array.from({ length: 5 }, (_, i) => node(String(i), i, i, 200 + i * 20, 100)), boxes = arrange(items, all(items), 'grid').map(boxOf);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    }
  });
  it('separates things so that each one is shown alone, and what comes after gives room', () => {
    const items = [node('a', 0, 0, 400, 200), node('b', 560, 0, 400, 200), node('c', 2400, 0, 400, 200)], next = arrange(items, new Set(['a', 'b']), 'apart');
    expect(findGroups(next).map(g => [...g.ids])).toEqual([['a'], ['b'], ['c']]);
    expect(next[0].position.x).toBe(0);
    expect(next[1].position.x).toBe(400 + APART);
    expect(next[2].position.x - (next[1].position.x + 400)).toBe(APART);
  });
  it('does not touch what was not selected, nor a single thing', () => {
    const items = [node('a', 0, 0, 100, 100), node('b', 50, 300, 100, 100), node('other', -900, 0, 100, 100)];
    expect(arrange(items, new Set(['a', 'b']), 'row')[2]).toBe(items[2]);
    expect(arrange(items, new Set(['a']), 'row')).toBe(items);
  });
});
