import { describe, expect, it } from 'vitest';
import { addScene, boxOf, cameraFor, centerOf, changedScene, CLOSE_UP, contentsOf, duplicateScene, ELEMENT_GAP, fill, framesOf, insideOf, isRow, joinNext, keepInside, moveScene, place, removeScene, resized, sceneAt, SCENE_GAP, sceneTitle, SCREEN, separate, touching, wholeScene, without, type Board } from './scenes';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width = 400, height = 200, data: Partial<SlideNode['data']> = {}): SlideNode =>
  ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', src: 'https://example.com/a.png', color: '#fff', background: 'transparent', fontSize: 24, ...data } });
/** The board with this in each scene, with the positions counted from the middle of its screen. */
const board = (...scenes: SlideNode[][]) => scenes.reduce<Board>((all, inside, i) => fill(all, i, inside), { nodes: [], scenes: scenes.map((_, i) => ({ id: `cena-${i + 1}` })) });
const names = (b: Board) => contentsOf(b).map(list => list.map(n => n.id).sort().join('+'));
const places = (b: Board, scene: number) => Object.fromEntries(insideOf(b, scene).map(n => [n.id, n.position]));
const boxes = (b: Board, scene: number) => insideOf(b, scene).map(boxOf);
const within = (b: Board, scene: number) => { const { width, height } = framesOf(b.scenes)[scene]; return boxes(b, scene).every(a => a.x >= -width / 2 && a.x + a.width <= width / 2 && a.y >= -height / 2 && a.y + a.height <= height / 2); };
const apart = (b: Board, scene: number) => boxes(b, scene).every((a, i, all) => all.every((c, j) => i === j || !touching(a, c)));
/** Three scenes: two elements put anywhere by hand, one in the middle, one in a corner. */
const three = () => board([node('a1', -900, -500), node('a2', 300, 200)], [node('b', -200, -100)], [node('c', 500, 300)]);

describe('the screens of the scenes', () => {
  it('are side by side, at the same distance and with the middle at the same height', () => {
    expect(framesOf([{ id: 'a' }, { id: 'b', scale: 1.5 }, { id: 'c' }])).toEqual([
      { id: 'a', x: 0, y: -540, width: 1920, height: 1080 },
      { id: 'b', x: 1920 + SCENE_GAP, y: -810, width: 2880, height: 1620 },
      { id: 'c', x: 1920 + SCENE_GAP + 2880 + SCENE_GAP, y: -540, width: 1920, height: 1080 },
    ]);
  });
  it('keep what was put in them, however far apart or close together it is', () => {
    const b = board([node('left', -950, -530, 100, 100), node('right', 850, 430, 100, 100)], [node('near', -960, 0, 100, 100)], []);
    expect(names(b)).toEqual(['left+right', 'near', '']);
    expect(sceneAt(framesOf(b.scenes), -5000)).toBe(0);
    expect(sceneAt(framesOf(b.scenes), 1920 + SCENE_GAP * .4)).toBe(0);
    expect(sceneAt(framesOf(b.scenes), 1920 + SCENE_GAP * .6)).toBe(1);
  });
});

describe('changing the scenes', () => {
  it('adds an empty one without touching what is in the others', () => {
    const before = three(), next = addScene(before, 1, { id: 'nova' });
    expect(next.scenes.map(s => s.id)).toEqual(['cena-1', 'nova', 'cena-2', 'cena-3']);
    expect(names(next)).toEqual(['a1+a2', '', 'b', 'c']);
    expect([0, 2, 3].map(i => places(next, i))).toEqual([0, 1, 2].map(i => places(before, i)));
  });
  it('deletes one with everything in it, and always leaves a scene to work on', () => {
    const next = removeScene(three(), 0);
    expect(names(next)).toEqual(['b', 'c']);
    expect(places(next, 1)).toEqual({ c: { x: 500, y: 300 } });
    const last = removeScene(board([node('a', 0, 0)]), 0);
    expect(names(last)).toEqual(['']);
    expect(last.scenes[0].id).not.toBe('cena-1');
  });
  it('takes one to any place in the order, with everything where it was in it', () => {
    const before = three(), next = moveScene(before, 0, 2);
    expect(names(next)).toEqual(['b', 'c', 'a1+a2']);
    expect(places(next, 2)).toEqual(places(before, 0));
    expect(names(moveScene(next, 2, 0))).toEqual(names(before));
    for (const [from, to] of [[0, -1], [2, 3], [1, 1], [9, 0]]) expect(moveScene(before, from, to)).toBe(before);
  });
  it('copies one right after it', () => {
    const before = three(), next = duplicateScene(before, 0);
    expect(contentsOf(next).map(l => l.length)).toEqual([2, 2, 1, 1]);
    expect(boxes(next, 1)).toEqual(boxes(before, 0));
    expect(new Set(next.nodes.map(n => n.id)).size).toBe(6);
    expect(new Set(next.scenes.map(s => s.id)).size).toBe(4);
  });
  it('joins one with the next', () => {
    const next = joinNext(board([node('a', -200, -100)], [node('b', -200, -100)], [node('c', 0, 0)]), 0);
    expect(names(next)).toEqual(['a+b', 'c']);
    expect(places(next, 0)).toEqual({ a: { x: -400 - ELEMENT_GAP / 2, y: -100 }, b: { x: ELEMENT_GAP / 2, y: -100 } });
    expect(places(next, 1)).toEqual({ c: { x: 0, y: 0 } });
    const before = three(); expect(joinNext(before, 2)).toBe(before);
  });
  it('gives each of these elements a scene of its own, in the order they are in', () => {
    const next = separate(three(), new Set(['a1', 'a2']));
    expect(names(next)).toEqual(['a1', 'a2', 'b', 'c']);
    expect(places(next, 1)).toEqual({ a2: { x: -200, y: -100 } });
    const some = separate(board([node('y', 100, 0), node('x', -600, 0), node('stays', 600, 300)]), new Set(['x', 'y']));
    expect(names(some)).toEqual(['stays', 'x', 'y']);
    expect(places(some, 0)).toEqual({ stays: { x: 600, y: 300 } });
    const before = three(); expect(separate(before, new Set(['a1']))).toBe(before);
  });
  it('knows which scene is not the same as before', () => {
    const before = three();
    expect(changedScene(before, three())).toBe(-1);
    expect(changedScene(before, addScene(before, 1))).toBe(1);
    expect(changedScene(before, place(before, 2, [node('new', 0, 0)]))).toBe(2);
    expect(changedScene(before, { ...before, nodes: before.nodes.map(n => n.id === 'b' ? { ...n, data: { ...n.data, color: '#000' } } : n) })).toBe(1);
  });
});

describe('putting something in a scene', () => {
  it('goes to the middle of an empty one', () => {
    const next = place(board([], [node('b', 700, 0)]), 0, [node('new', 5, 5, 600, 300)]);
    expect(places(next, 0)).toEqual({ new: { x: -300, y: -150 } });
    expect(isRow(next, 0)).toBe(true);
    expect(places(next, 1)).toEqual({ b: { x: 700, y: 0 } });
  });
  it('goes beside what is in the middle, and everything stays centered', () => {
    let next = place(board([]), 0, [node('a', 0, 0)]);
    next = place(next, 0, [node('b', 0, 0, 200, 600)]);
    expect(places(next, 0)).toEqual({ a: { x: -380, y: -100 }, b: { x: 180, y: -300 } });
    next = place(next, 0, [node('c', 0, 0, 300, 100)]);
    expect(isRow(next, 0) && apart(next, 0) && within(next, 0)).toBe(true);
  });
  it('never moves what someone arranged by hand', () => {
    const before = board([node('a', -900, -500), node('b', 500, 300)]);
    let next = before;
    for (let i = 0; i < 6; i++) next = place(next, 0, [node(`new${i}`, 0, 0, 300, 200)]);
    expect(places(next, 0)).toMatchObject(places(before, 0));
    expect(next.scenes).toEqual(before.scenes);
    expect(apart(next, 0) && within(next, 0)).toBe(true);
  });
  it('goes over a picture that fills the screen instead of beside it', () => {
    const next = place(board([node('back', -960, -540, 1920, 1080)]), 0, [node('title', 0, 0, 800, 100)]);
    expect(places(next, 0)).toEqual({ back: { x: -960, y: -540 }, title: { x: -400, y: -50 } });
    expect(next.scenes[0].scale).toBeUndefined();
  });
  it('makes the scene bigger only when there is no room left, and smaller again once there is', () => {
    let next = board([], [node('b', 500, 300)]);
    for (let i = 0; i < 4; i++) next = place(next, 0, [node(`big${i}`, 0, 0, 800, 450)]);
    expect(next.scenes[0].scale).toBeGreaterThan(1);
    expect(within(next, 0) && apart(next, 0)).toBe(true);
    expect(names(next)[1]).toBe('b');
    expect(places(next, 1)).toEqual({ b: { x: 500, y: 300 } });
    next = without(next, new Set(['big0', 'big3']));
    expect(names(next)).toEqual(['big1+big2', 'b']);
    expect(next.scenes[0].scale ?? 1).toBeLessThan(1.6);
    expect(places(without(next, new Set(['big1', 'big2'])), 1)).toEqual({ b: { x: 500, y: 300 } });
    expect(without(next, new Set(['big1', 'big2'])).scenes[0]).toEqual({ id: 'cena-1' });
  });
  it('does not make the scene bigger because of something left partly out of it by hand', () => {
    const next = place(board([node('a', 800, -100), node('b', -900, -500)]), 0, [node('new', 0, 0, 200, 200)]);
    expect(next.scenes[0].scale).toBeUndefined();
    expect(places(next, 0).a).toEqual({ x: 800, y: -100 });
  });
  it('leaves the list of elements in the same order, so that videos keep playing', () => {
    const before = three();
    expect(place(before, 1, [node('new', 0, 0)]).nodes.map(n => n.id)).toEqual([...before.nodes.map(n => n.id), 'new']);
    expect(moveScene(before, 0, 2).nodes.map(n => n.id)).toEqual(before.nodes.map(n => n.id));
  });
});

describe('moving and resizing in a scene', () => {
  const frames = framesOf([{ id: 'a' }, { id: 'b' }]);
  it('keeps what is dragged whole inside the screen', () => {
    expect(keepInside([{ x: 100, y: 0, width: 400, height: 200 }], frames)).toEqual([{ x: 0, y: 0 }]);
    expect(keepInside([{ x: -300, y: 500, width: 400, height: 200 }], frames)).toEqual([{ x: 300, y: -160 }]);
    // Halfway to the next scene, it goes to the closest one.
    expect(keepInside([{ x: 2600, y: 0, width: 400, height: 200 }], frames)).toEqual([{ x: 120, y: 0 }]);
  });
  it('keeps at least the middle of what does not fit, or does not have to', () => {
    expect(keepInside([{ x: -2000, y: -700, width: 3000, height: 1400 }], frames)).toEqual([{ x: 500, y: 0 }]);
    expect(keepInside([{ x: -100, y: 0, width: 400, height: 200 }], frames, false)).toEqual([{ x: 0, y: 0 }]);
    expect(keepInside([{ x: -300, y: 0, width: 400, height: 200 }], frames, false)).toEqual([{ x: 100, y: 0 }]);
  });
  it('moves a group together', () => {
    const [a, b] = keepInside([{ x: -50, y: 0, width: 100, height: 100 }, { x: 600, y: 0, width: 100, height: 100 }], frames);
    expect(a).toEqual({ x: 50, y: 0 }); expect(b).toEqual(a);
  });
  it('grows a text to the side that is free', () => {
    const text = node('t', 0, 0, 200, 100, { kind: 'text', align: 'center' }), size = { width: 300, height: 200 };
    expect(resized(text, size, []).position).toEqual({ x: -50, y: -50 });
    expect(resized(text, size, [{ x: 300, y: 0, width: 100, height: 100 }]).position.x).toBe(-100);
    expect(resized(text, size, [{ x: -300, y: 0, width: 100, height: 100 }]).position.x).toBe(0);
    // A title over a picture goes up.
    expect(resized(text, size, [{ x: 0, y: 140, width: 200, height: 300 }]).position).toEqual({ x: -50, y: -100 });
  });
});

describe('what is seen', () => {
  const stage = { width: 1920, height: 1080 };
  it('shows the whole screen of the scene while editing, below what covers the top', () => {
    const [frame] = framesOf([{ id: 'a' }]), { zoom, ...middle } = wholeScene(frame, { width: 1000, height: 700 }, 50);
    expect(frame.width * zoom).toBeLessThanOrEqual(1000);
    expect(frame.height * zoom).toBeLessThanOrEqual(650);
    expect(middle.x).toBe(centerOf(frame).x);
    expect((frame.y - middle.y) * zoom + 350).toBeGreaterThanOrEqual(50);
    expect(wholeScene(frame, { width: 390, height: 300 }).zoom).toBeGreaterThan(.18);
  });
  it('fills the screen with each scene while presenting, up to a limit', () => {
    const zoom = (width: number, height: number) => cameraFor({ x: 0, y: 0, width, height }, stage).zoom;
    expect(zoom(140, 140)).toBe(CLOSE_UP);
    expect(zoom(1000, 300) * 1000).toBeCloseTo(1920 * .86);
    expect(zoom(400, 600) * 600).toBeCloseTo(1080 * .8);
    expect(zoom(8000, 600)).toBeCloseTo(.2064);
    expect(SCREEN).toEqual(stage);
  });
  it('names a scene after its first words, or what it shows', () => {
    expect(sceneTitle([node('i', 0, 0), node('t', 0, 300, 400, 100, { kind: 'text', text: ' Minha\nhistória ' })])).toBe('Minha história');
    expect(sceneTitle([node('i', 0, 0)])).toBe('Imagem');
    expect(sceneTitle([node('t', 0, 0, 400, 100, { kind: 'text', text: 'a'.repeat(90) })])).toHaveLength(48);
    expect(sceneTitle([])).toBe('vazia');
  });
});
