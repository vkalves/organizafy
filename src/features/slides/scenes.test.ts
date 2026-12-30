import { describe, expect, it } from 'vitest';
import { appendTo, boxOf, cameraFor, centerOf, CLOSE_UP, closeGap, ELEMENT_GAP, findScenes, isLinedUp, joinNext, lineUp, lineUpScenes, openData, reorderScenes, resizeInScene, SCENE_GAP, sceneTitle, separate, startScene, withoutScene } from './scenes';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width = 400, height = 200, data: Partial<SlideNode['data']> = {}): SlideNode =>
  ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', src: 'https://example.com/a.png', color: '#fff', background: 'transparent', fontSize: 24, ...data } });
const at = (nodes: SlideNode[], id: string) => nodes.find(n => n.id === id)!.position;
const order = (nodes: SlideNode[]) => findScenes(nodes).map(s => [...s.ids].sort().join('+'));
/** Three scenes on one line: two elements, one, one. */
const line = () => [node('c', 5000, 0), node('a1', 0, 0), node('b', 2600, -100, 400, 400), node('a2', 560, 0)];

describe('scenes on the line', () => {
  it('groups what is close and reads from left to right, then the row below', () => {
    expect(order(line())).toEqual(['a1+a2', 'b', 'c']);
    expect(order([...line(), node('low', 100, 4000), node('low2', 3000, 4100)])).toEqual(['a1+a2', 'b', 'c', 'low', 'low2']);
    expect(findScenes([])).toEqual([]);
  });
  it('adds an element beside the scene, on its center line, and keeps the distance to the next one', () => {
    const nodes = line(), next = appendTo(nodes, findScenes(nodes)[0], node('new', 0, 0, 900, 500));
    expect(at(next, 'new')).toEqual({ x: 960 + ELEMENT_GAP, y: 100 - 250 });
    expect(order(next)).toEqual(['a1+a2+new', 'b', 'c']);
    expect(at(next, 'b').x - (960 + ELEMENT_GAP + 900)).toBe(SCENE_GAP);
    expect(at(next, 'c').x - at(next, 'b').x).toBeGreaterThanOrEqual(400 + SCENE_GAP);
    expect(at(nodes, 'b').x).toBe(2600);
  });
  it('starts a scene between two others without touching either', () => {
    const next = startScene(line(), node('new', 0, 0, 600, 600), { x: 961, y: 100 });
    expect(order(next)).toEqual(['a1+a2', 'new', 'b', 'c']);
    expect(at(next, 'new')).toEqual({ x: 960 + SCENE_GAP, y: 100 - 300 });
    expect(at(next, 'b').x).toBe(960 + SCENE_GAP + 600 + SCENE_GAP);
  });
  it('starts the first scene where it was asked to', () => {
    expect(at(startScene([], node('new', 0, 0), { x: 0, y: 0 }), 'new')).toEqual({ x: -200, y: -100 });
  });
  it('reads scattered scenes from left to right, whatever their height', () => {
    expect(order([node('d', 6000, -900), node('b', 2000, 700), node('a', 0, 0), node('c', 4000, -300)])).toEqual(['a', 'b', 'c', 'd']);
    // Only what is below another scene starts a new row.
    expect(order([node('b2', 2100, 1700), node('a2', 2000, 0), node('b1', 100, 1500), node('a1', 0, 100)])).toEqual(['a1', 'a2', 'b1', 'b2']);
  });
  it('takes a scene to any place in the order, with everything on one line at the same distance', () => {
    const next = reorderScenes(line(), 0, 2), scenes = findScenes(next);
    expect(order(next)).toEqual(['b', 'c', 'a1+a2']);
    expect(at(next, 'a2').x - at(next, 'a1').x).toBe(560);
    expect(scenes.slice(1).map((s, i) => s.box.x - scenes[i].box.x - scenes[i].box.width)).toEqual([SCENE_GAP, SCENE_GAP]);
    expect(order(reorderScenes(next, 2, 0))).toEqual(['a1+a2', 'b', 'c']);
    expect(order(reorderScenes([node('c', 4000, 900), node('a', 0, 0), node('b', 2000, -800)], 2, 0))).toEqual(['c', 'a', 'b']);
    const nodes = line(); expect(reorderScenes(nodes, 0, -1)).toBe(nodes); expect(reorderScenes(nodes, 2, 3)).toBe(nodes); expect(reorderScenes(nodes, 1, 1)).toBe(nodes);
  });
  it('knows when the scenes are scattered', () => {
    const messy = [node('a', 0, 0), node('b', 2000, 900), node('c', 4000, -300)];
    expect(isLinedUp(findScenes(messy))).toBe(false);
    expect(isLinedUp(findScenes(lineUpScenes(messy)))).toBe(true);
    expect(isLinedUp(findScenes([node('a', 0, 0), node('b', 9000, 0)]))).toBe(false);
    expect(isLinedUp([])).toBe(true);
  });
  it('joins a scene with the next one and brings the rest along', () => {
    const next = joinNext(line(), 0);
    expect(order(next)).toEqual(['a1+a2+b', 'c']);
    expect(at(next, 'b')).toEqual({ x: 960 + ELEMENT_GAP, y: -100 });
    expect(at(next, 'c').x - at(next, 'b').x).toBe(2400);
    const nodes = line(); expect(joinNext(nodes, 2)).toBe(nodes);
  });
  it('deletes a scene and closes the space it leaves', () => {
    const next = withoutScene(line(), 1);
    expect(order(next)).toEqual(['a1+a2', 'c']);
    expect(at(next, 'c').x).toBe(2600);
    expect(order(withoutScene(line(), 2))).toEqual(['a1+a2', 'b']);
  });
  it('names a scene after its first words, or what it shows', () => {
    expect(sceneTitle([node('i', 0, 0), node('t', 0, 300, 400, 100, { kind: 'text', text: ' Minha\nhistória ' })])).toBe('Minha história');
    expect(sceneTitle([node('i', 0, 0)])).toBe('Imagem');
    expect(sceneTitle([node('t', 0, 0, 400, 100, { kind: 'text', text: 'a'.repeat(90) })])).toHaveLength(48);
  });
  it('gives each selected element its own scene and pushes the rest', () => {
    const next = separate(line(), new Set(['a1', 'a2']));
    expect(order(next)).toEqual(['a1', 'a2', 'b', 'c']);
    expect(at(next, 'b').x - at(next, 'a2').x - 400).toBe(SCENE_GAP);
  });
  it('puts scattered scenes on one line without changing what is inside', () => {
    const next = lineUpScenes([node('a', 0, 0), node('b1', 200, 3000), node('b2', 700, 3050)]);
    const scenes = findScenes(next);
    expect(scenes.map(s => centerOf(s.box).y)).toEqual([100, 100]);
    expect(at(next, 'b2').y - at(next, 'b1').y).toBe(50);
  });
  it('lines up a selection in both directions', () => {
    const items = [node('a', 0, 0, 100, 100), node('b', 30, 40, 300, 50)], ids = new Set(['a', 'b']);
    const row = lineUp(items, ids, 'x').map(boxOf), column = lineUp(items, ids, 'y').map(boxOf);
    expect(centerOf(row[0]).y).toBe(centerOf(row[1]).y);
    expect(row[1].x - row[0].x - 100).toBe(ELEMENT_GAP);
    expect(centerOf(column[0]).x).toBe(centerOf(column[1]).x);
    expect(column[1].y).toBeGreaterThan(column[0].y + 100);
  });
});

describe('growing an element', () => {
  it('grows from the middle when it is alone', () => {
    expect(at(resizeInScene([node('a', 0, 0)], 'a', { width: 600, height: 300 }), 'a')).toEqual({ x: -100, y: -50 });
  });
  it('pushes what is beside it and the following scenes', () => {
    const next = resizeInScene(line(), 'a1', { width: 1400, height: 200 });
    expect(at(next, 'a1').x).toBe(0);
    expect(at(next, 'a2').x).toBe(1560);
    expect(at(next, 'b').x - 1960).toBe(SCENE_GAP);
  });
  it('gives back the space a new text did not need, without getting closer than usual', () => {
    const wide = startScene(line(), node('new', 0, 0, 600, 100), { x: 961, y: 100 });
    const short = closeGap(resizeInScene(wide, 'new', { width: 100, height: 100 }), 'new', 500);
    expect(at(short, 'new').x).toBe(960 + SCENE_GAP);
    expect(at(short, 'b').x).toBe(960 + SCENE_GAP + 100 + SCENE_GAP);
    expect(at(short, 'a1')).toEqual({ x: 0, y: 0 });
    expect(closeGap(short, 'new', 500)).toEqual(short);
  });
  it('keeps a title centered above its image and grows it upwards', () => {
    const next = resizeInScene([node('title', 100, -140, 200, 100), node('image', 0, 0)], 'title', { width: 300, height: 200 });
    expect(at(next, 'title')).toEqual({ x: 50, y: -240 });
    expect(at(next, 'image')).toEqual({ x: 0, y: 0 });
  });
});

describe('camera', () => {
  it('shows every scene at the same scale and only shrinks what does not fit', () => {
    const stage = { width: 1920, height: 1080 };
    expect(cameraFor({ x: 0, y: 0, width: 300, height: 100 }, stage)).toEqual({ x: 150, y: 50, zoom: 1 });
    expect(cameraFor({ x: 0, y: 0, width: 800, height: 600 }, stage).zoom).toBe(1);
    expect(cameraFor({ x: 0, y: 0, width: 8000, height: 600 }, stage).zoom).toBeCloseTo(.2064);
  });
  it('fills the screen with each scene while presenting, up to a limit', () => {
    const stage = { width: 1920, height: 1080 }, zoom = (width: number, height: number) => cameraFor({ x: 0, y: 0, width, height }, stage, CLOSE_UP).zoom;
    expect(zoom(140, 140)).toBe(CLOSE_UP);
    expect(zoom(1000, 300) * 1000).toBeCloseTo(1920 * .86);
    expect(zoom(400, 600) * 600).toBeCloseTo(1080 * .8);
    expect(zoom(8000, 600)).toBeCloseTo(.2064);
  });
});

describe('presentations made with separate slides', () => {
  const old = { kind: 'slides', version: 1, theme: 'preto', viewport: { x: 0, y: 0, zoom: 1 },
    pages: [{ id: 'p1', width: 1600, height: 900, background: '#123456' }, { id: 'vazio', width: 1600, height: 900 }, { id: 'p2', width: 1600, height: 900 }],
    nodes: [
      node('t', 100, 100, 800, 200, { kind: 'text', text: 'Um\nDois', list: 'number', page: 'p1' } as object),
      node('seta', 100, 500, 400, 40, { kind: 'shape', shape: 'arrow', strokeWidth: 8, page: 'p1' } as object),
      node('foto', 0, 0, 1600, 900, { page: 'p2' } as object),
      node('espaco', 0, 0, 100, 100, { src: undefined, page: 'p2' } as object),
    ] };
  it('opens them as scenes side by side, with their background and without losing content', () => {
    const data = openData(old as never as { nodes: SlideNode[] });
    expect(data).not.toHaveProperty('pages');
    expect(order(data.nodes)).toEqual(['fundo-p1+seta+t', 'foto']);
    expect(data.nodes.find(n => n.id === 't')!.data.text).toBe('1. Um\n2. Dois');
    expect(data.nodes.find(n => n.id === 'seta')!.data).toMatchObject({ kind: 'drawing', strokeWidth: 8 });
    expect(JSON.stringify(openData(old as never))).toBe(JSON.stringify(data));
  });
  it('leaves every other presentation as it is', () => {
    const data = { nodes: line() };
    expect(openData(data)).toBe(data);
  });
});
