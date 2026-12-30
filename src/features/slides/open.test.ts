import { describe, expect, it } from 'vitest';
import { openData } from './open';
import { boundsOf, boxOf, centerOf, contentsOf, framesOf, insideOf } from './scenes';
import { emptySlides, type SlideData, type SlideNode } from './types';

const node = (id: string, x: number, y: number, width = 400, height = 200, data: object = {}): SlideNode =>
  ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', src: 'https://example.com/a.png', color: '#fff', background: 'transparent', fontSize: 24, ...data } });
const open = (nodes: SlideNode[], more: object = {}) => openData({ ...emptySlides(), nodes, ...more } as SlideData);
const names = (data: ReturnType<typeof openData>) => contentsOf(data).map(list => list.map(n => n.id).sort().join('+'));

describe('presentations saved without scenes', () => {
  it('get one for each group of elements that are close, from left to right', () => {
    expect(names(open([node('c', 5000, 0), node('a1', 0, 0), node('b', 2600, -100), node('a2', 560, 0)]))).toEqual(['a1+a2', 'b', 'c']);
    expect(names(open([node('d', 6000, -900), node('b', 2000, 700), node('a', 0, 0), node('c', 4000, -300)]))).toEqual(['a', 'b', 'c', 'd']);
  });
  it('read what is below another scene as the next row', () => {
    expect(names(open([node('b2', 2100, 1700), node('a2', 2000, 0), node('b1', 100, 1500), node('a1', 0, 100)]))).toEqual(['a1', 'a2', 'b1', 'b2']);
  });
  it('show each scene in the middle of its screen, arranged as it was', () => {
    const data = open([node('a1', 0, 900), node('a2', 560, 1000), node('b', 9000, -3000)]);
    data.scenes.forEach((_, i) => { const { x, y } = centerOf(boundsOf(insideOf(data, i).map(boxOf))!); expect([x, y]).toEqual([0, 0]); });
    const at = (id: string) => data.nodes.find(n => n.id === id)!.position;
    expect([at('a2').x - at('a1').x, at('a2').y - at('a1').y]).toEqual([560, 100]);
  });
  it('get a bigger screen when what is in a scene does not fit in the normal one', () => {
    const data = open([node('a', 0, 0, 2000, 300), node('b', 2300, 0, 2000, 300), node('c', 9000, 0)]), [wide, normal] = framesOf(data.scenes), inside = boundsOf(insideOf(data, 0).map(boxOf))!;
    expect(names(data)).toEqual(['a+b', 'c']);
    expect(wide.width).toBeGreaterThan(inside.width);
    expect(normal.width).toBe(1920);
  });
  it('always have a scene to work on', () => {
    expect(open([])).toMatchObject({ nodes: [], scenes: [{ id: 'cena-1' }] });
  });
  it('open the same way every time, so that looking is not a change', () => {
    const nodes = [node('a', 0, 0), node('b', 3000, 400)], first = open(nodes);
    expect(JSON.stringify(open(nodes))).toBe(JSON.stringify(first));
    expect(JSON.stringify(openData(first))).toBe(JSON.stringify(first));
  });
});

describe('presentations saved with scenes', () => {
  it('keep them, even the empty ones and with everything far apart', () => {
    const nodes = [node('a', 0, -540, 100, 100), node('b', 1820, 440, 100, 100)], scenes = [{ id: 'x' }, { id: 'y' }, { id: 'z', scale: 1.5 }], data = open(nodes, { scenes });
    expect(data.scenes).toEqual(scenes);
    expect(data.nodes).toEqual(nodes);
    expect(names(data)).toEqual(['a+b', '', '']);
  });
  it('are put in order again when an old copy of the page moved the elements away', () => {
    const data = open([node('a', 700, -100), node('b', 750, 4000), node('c', 9000, 0)], { scenes: [{ id: 'x' }, { id: 'y' }] });
    expect(data.nodes).toHaveLength(3);
    expect(names(data)).toEqual(['a', 'c', 'b']);
  });
  it('survive a list of scenes that makes no sense', () => {
    for (const scenes of ['x', [], [null], [{ id: 1 }], [{ id: 'x' }, { id: 'x' }]]) expect(names(open([node('a', 0, 0)], { scenes }))).toEqual(['a']);
    expect(open([node('a', 700, -100)], { scenes: [{ id: 'x', scale: -4 }] }).scenes).toEqual([{ id: 'x' }]);
  });
});

describe('presentations made with separate slides', () => {
  const old = { kind: 'slides', version: 1, theme: 'preto', viewport: { x: 0, y: 0, zoom: 1 },
    pages: [{ id: 'p1', width: 1600, height: 900, background: '#123456' }, { id: 'vazio', width: 1600, height: 900 }, { id: 'p2', width: 1600, height: 900 }],
    nodes: [
      node('t', 100, 100, 800, 200, { kind: 'text', text: 'Um\nDois', list: 'number', page: 'p1' }),
      node('seta', 100, 500, 400, 40, { kind: 'shape', shape: 'arrow', strokeWidth: 8, page: 'p1' }),
      node('foto', 0, 0, 1600, 900, { page: 'p2' }),
      node('espaco', 0, 0, 100, 100, { src: undefined, page: 'p2' }),
    ] } as unknown as SlideData;
  it('open as scenes, with their background and without losing content', () => {
    const data = openData(old);
    expect(data).not.toHaveProperty('pages');
    expect(names(data)).toEqual(['fundo-p1+seta+t', 'foto']);
    expect(data.nodes.find(n => n.id === 't')!.data.text).toBe('1. Um\n2. Dois');
    expect(data.nodes.find(n => n.id === 'seta')!.data).toMatchObject({ kind: 'drawing', strokeWidth: 8 });
    expect(JSON.stringify(openData(old))).toBe(JSON.stringify(data));
  });
});
