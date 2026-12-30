import { describe, expect, it } from 'vitest';
import { findGroups } from './groups';
import { openData } from './open';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width = 400, height = 200, data: object = {}): SlideNode =>
  ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', src: 'https://example.com/a.png', color: '#fff', background: 'transparent', fontSize: 24, ...data } });
const order = (nodes: SlideNode[]) => findGroups(nodes).map(g => [...g.ids].sort().join('+'));

describe('presentations made with separate slides', () => {
  const old = { kind: 'slides', version: 1, theme: 'preto', viewport: { x: 0, y: 0, zoom: 1 },
    pages: [{ id: 'p1', width: 1600, height: 900, background: '#123456' }, { id: 'vazio', width: 1600, height: 900 }, { id: 'p2', width: 1600, height: 900 }],
    nodes: [
      node('t', 100, 100, 800, 200, { kind: 'text', text: 'Um\nDois', list: 'number', page: 'p1' }),
      node('seta', 100, 500, 400, 40, { kind: 'shape', shape: 'arrow', strokeWidth: 8, page: 'p1' }),
      node('foto', 0, 0, 1600, 900, { page: 'p2' }),
      node('espaco', 0, 0, 100, 100, { src: undefined, page: 'p2' }),
    ] };
  it('open side by side on the panel, with their background and without losing content', () => {
    const data = openData(old);
    expect(data).not.toHaveProperty('pages');
    expect(order(data.nodes)).toEqual(['fundo-p1+seta+t', 'foto']);
    expect(data.nodes.find(n => n.id === 't')!.data.text).toBe('1. Um\n2. Dois');
    expect(data.nodes.find(n => n.id === 'seta')!.data).toMatchObject({ kind: 'drawing', strokeWidth: 8 });
    expect(JSON.stringify(openData(old))).toBe(JSON.stringify(data));
  });
});

describe('every other presentation', () => {
  it('is left as it is', () => {
    const data = { nodes: [node('a', 0, 0), node('b', 3000, 0)] };
    expect(openData(data)).toBe(data);
  });
  it('loses nothing but the list of scenes when it was saved with one', () => {
    const nodes = [node('a', 700, -100), node('b', 3500, -100)], viewport = { x: 5, y: 6, zoom: .5 };
    const data = openData({ kind: 'slides', version: 1, background: '#000000', nodes, viewport, scenes: [{ id: 'x' }, { id: 'y', scale: 1.5 }], last: 'y' });
    expect(data).toEqual({ kind: 'slides', version: 1, background: '#000000', nodes, viewport });
    expect(order(data.nodes)).toEqual(['a', 'b']);
  });
});
