import { describe, expect, it } from 'vitest';
import { arrange, arranged } from './layout';
import { boundsOf, boxOf, centerOf, contentsOf, fill, framesOf, insideOf, touching, type Board } from './scenes';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width: number, height: number): SlideNode => ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', color: '#fff', background: 'transparent', fontSize: 24 } });
const messy = () => [node('a', -90, 100, 120, 200), node('b', 700, -200, 400, 100), node('c', -80, 120, 300, 300), node('d', 20, 0, 200, 80)];
const at = (nodes: SlideNode[], id: string) => boxOf(nodes.find(n => n.id === id)!);

describe('arranging elements', () => {
  it.each(['row', 'column', 'grid'] as const)('puts them in a %s without overlapping, around the point they were around', mode => {
    const items = messy(), result = arranged(items, mode), boxes = result.map(boxOf), was = centerOf(boundsOf(items.map(boxOf))!), now = centerOf(boundsOf(boxes)!);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => expect(touching(a, b)).toBe(false)));
    expect(result.map(n => n.id)).toEqual(['a', 'b', 'c', 'd']);
    if (mode !== 'column') expect(now.x).toBeCloseTo(was.x);
    if (mode !== 'row') expect(now.y).toBeCloseTo(was.y);
    expect(items[0].position).toEqual({ x: -90, y: 100 });
  });
  it('keeps the order they were in and lines up their middles', () => {
    const row = arranged(messy(), 'row'), column = arranged(messy(), 'column');
    expect([...row].sort((a, b) => a.position.x - b.position.x).map(n => n.id)).toEqual(['a', 'c', 'd', 'b']);
    expect(new Set(row.map(n => centerOf(boxOf(n)).y)).size).toBe(1);
    expect([...column].sort((a, b) => a.position.y - b.position.y).map(n => n.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(new Set(column.map(n => centerOf(boxOf(n)).x)).size).toBe(1);
  });
  it('does nothing to a single element', () => {
    const [one] = messy(), items = [one];
    expect(arranged(items, 'grid')).toBe(items);
    expect(arranged([], 'row')).toEqual([]);
  });
});
describe('arranging a scene', () => {
  const board = (): Board => fill(fill({ nodes: [], scenes: [{ id: 'x' }, { id: 'y' }] }, 0, messy()), 1, [node('other', 500, 300, 100, 100)]);
  it('puts everything in the middle when nothing else is there', () => {
    const next = arrange(board(), new Set(['a', 'b', 'c', 'd']), 'row'), middle = centerOf(boundsOf(insideOf(next, 0).map(boxOf))!);
    expect(middle.x).toBeCloseTo(0); expect(middle.y).toBeCloseTo(0);
    expect(at(insideOf(next, 1), 'other')).toMatchObject({ x: 500, y: 300 });
  });
  it('leaves the rest of the scene where it is', () => {
    const next = arrange(board(), new Set(['a', 'c']), 'column');
    expect(at(insideOf(next, 0), 'b')).toMatchObject({ x: 700, y: -200 });
    expect(contentsOf(next).map(l => l.length)).toEqual([4, 1]);
  });
  it('makes the screen bigger if what was arranged does not fit', () => {
    const tall = fill({ nodes: [], scenes: [{ id: 'x' }] }, 0, [node('a', 0, 0, 300, 700), node('b', -400, -200, 300, 700)]), next = arrange(tall, new Set(['a', 'b']), 'column');
    expect(framesOf(next.scenes)[0].height).toBeGreaterThan(boundsOf(next.nodes.map(boxOf))!.height);
    expect(arrange(next, new Set(['a', 'b']), 'row').scenes).toEqual([{ id: 'x' }]);
  });
  it('does nothing without at least two elements', () => {
    const before = board();
    expect(arrange(before, new Set(), 'row')).toBe(before);
    expect(arrange(before, new Set(['a']), 'row')).toBe(before);
  });
});
