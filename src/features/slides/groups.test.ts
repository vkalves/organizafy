import { describe, expect, it } from 'vitest';
import { APART, boxOf, cameraFor, centerOf, CLOSE_UP, findGroups, GAP, place, resizeText, touching } from './groups';
import type { SlideNode } from './types';

const node = (id: string, x: number, y: number, width = 400, height = 200, data: Partial<SlideNode['data']> = {}): SlideNode =>
  ({ id, type: 'slide', position: { x, y }, style: { width, height }, data: { kind: 'image', src: 'https://example.com/a.png', color: '#fff', background: 'transparent', fontSize: 24, ...data } });
const chosen = (nodes: SlideNode[], id: string) => nodes.map(n => ({ ...n, selected: n.id === id }));
const at = (nodes: SlideNode[], id: string) => nodes.find(n => n.id === id)!.position;
const order = (nodes: SlideNode[]) => findGroups(nodes).map(s => [...s.ids].sort().join('+'));
/** Three things on one line: two elements together, one, one. */
const line = () => [node('c', 5000, 0), node('a1', 0, 0), node('b', 2600, -100, 400, 400), node('a2', 560, 0)];
/** What a Full HD screen shows of the panel around this point. */
const view = (x: number, y = 100, width = 1920) => ({ x: x - width / 2, y: y - width * .28125, width, height: width * .5625 });
const covered = (nodes: SlideNode[]) => nodes.some((a, i) => nodes.slice(i + 1).some(b => touching(boxOf(a), boxOf(b))));

describe('what is shown together', () => {
  it('joins what is close and reads from left to right, then the line below', () => {
    expect(order(line())).toEqual(['a1+a2', 'b', 'c']);
    expect(order([...line(), node('low', 100, 4000), node('low2', 3000, 4100)])).toEqual(['a1+a2', 'b', 'c', 'low', 'low2']);
    expect(findGroups([])).toEqual([]);
  });
});

describe('where something new goes', () => {
  it('goes to the middle of the screen on an empty panel', () => {
    expect(at(place([], [node('new', 0, 0)], view(300, 50)), 'new')).toEqual({ x: 100, y: -50 });
    expect(place([], [], view(0))).toEqual([]);
  });
  it('goes beside what is on screen, on its line, and what comes after keeps its distance', () => {
    const nodes = line(), next = place(nodes, [node('new', 0, 0, 900, 500)], view(480));
    expect(at(next, 'new')).toEqual({ x: 960 + GAP, y: 100 - 250 });
    expect(order(next)).toEqual(['a1+a2+new', 'b', 'c']);
    expect(at(next, 'b').x - (960 + GAP + 900)).toBe(APART);
    expect(at(next, 'c').x - at(next, 'b').x).toBe(2400);
    for (const id of ['a1', 'a2']) expect(at(next, id)).toEqual(at(nodes, id));
    expect(covered(next)).toBe(false);
  });
  it('moves nothing when there is room', () => {
    const nodes = [node('a', 0, 0), node('b', 6000, 0)], next = place(nodes, [node('new', 0, 0)], view(200));
    expect(next.slice(0, 2)).toEqual(nodes);
    expect(next[0]).toBe(nodes[0]);
  });
  it('goes beside what is selected, but only if it can be seen', () => {
    expect(at(place(chosen(line(), 'b'), [node('new', 0, 0)], view(1700)), 'new')).toEqual({ x: 3000 + GAP, y: 0 });
    expect(at(place(chosen(line(), 'c'), [node('new', 0, 0)], view(480)), 'new').x).toBe(960 + GAP);
  });
  it('stays where one is looking when there is nothing around, on the line if it can be seen', () => {
    const far = place(line(), [node('new', 0, 0, 600, 600)], view(9000, 300));
    expect(at(far, 'new')).toEqual({ x: 8700, y: 100 - 300 });
    expect(at(place(line(), [node('new', 0, 0)], view(9000, 5000)), 'new')).toEqual({ x: 8800, y: 4900 });
    expect(order(far)).toEqual(['a1+a2', 'b', 'c', 'new']);
  });
  it('does not end up shown together with what it was put away from', () => {
    const next = place(line(), [node('new', 0, 0, 600, 600)], view(1780, 100, 1000));
    expect(order(next)).toEqual(['a1+a2', 'new', 'b', 'c']);
    expect(at(next, 'new').x).toBe(960 + APART);
    expect(at(next, 'b').x).toBe(960 + APART + 600 + APART);
  });
  it('goes to the end of the line when seen from far away', () => {
    const next = place(line(), [node('new', 0, 0)], view(2700, 100, 9000), { faraway: true });
    expect(at(next, 'new')).toEqual({ x: 5400 + APART, y: 0 });
    expect(next.slice(0, 4)).toEqual(line());
  });
  it('goes below what is being looked at when the end of the row is far away', () => {
    const row = Array.from({ length: 9 }, (_, i) => node(`i${i}`, i * 960, 0, 800, 500));
    const next = place(chosen(row, 'i2'), [node('new', 0, 0, 300, 300)], view(2320, 250, 2000));
    expect(at(next, 'new')).toEqual({ x: 1920 + 250, y: 580 });
    const again = place(chosen([...row, node('low', 1920, 540, 800, 300)], 'i2'), [node('new', 0, 0, 300, 300)], view(2320, 250, 2000));
    expect(at(again, 'new')).toEqual({ x: 1920 + 250, y: -380 });
    expect(at(place(chosen(row, 'i8'), [node('new', 0, 0, 300, 300)], view(8080, 250, 900)), 'new')).toEqual({ x: 8480 + GAP, y: 100 });
  });
  it('lines up with a picture and not with the title above it', () => {
    const nodes = [node('photo', 0, 0, 800, 500), node('title', 200, -120, 400, 80, { kind: 'text' })];
    expect(at(place(nodes, [node('new', 0, 0, 300, 300)], view(400)), 'new')).toEqual({ x: 800 + GAP, y: 100 });
  });
  it('never covers something of another line', () => {
    const nodes = [node('tall', 0, -900, 400, 1800), node('low', 1000, 1000, 400, 1400), node('other', 1020, 100, 300, 860)];
    const next = place(chosen(nodes, 'tall'), [node('new', 0, 0, 900, 700)], view(600, 0));
    expect(covered(next)).toBe(false);
  });
  it('puts a copy by the original when there is room, and otherwise after everything around it', () => {
    const nodes = [node('photo', 0, 0, 800, 500), node('note', 0, 600, 200, 80), node('side', 960, 0, 800, 500)], copy = [node('new', 0, 0, 200, 80)];
    expect(at(place(chosen(nodes, 'note'), copy, view(800), { copy: true }), 'new')).toEqual({ x: 200 + GAP, y: 600 });
    expect(at(place(chosen(nodes, 'note'), copy, view(800)), 'new').x).toBe(1760 + GAP);
    expect(at(place(chosen(nodes, 'photo'), [node('new', 0, 0, 800, 500)], view(800), { copy: true }), 'new')).toEqual({ x: 1760 + GAP, y: at(nodes, 'photo').y });
  });
  it('gives room for a copy that goes beyond what is around it', () => {
    const nodes = [node('photo', 0, 0, 300, 300), node('note', 0, 450, 200, 80), node('b', 1500, 0)], next = place(chosen(nodes, 'note'), [node('new', 0, 0, 900, 80)], view(800), { copy: true });
    expect(at(next, 'new')).toEqual({ x: 200 + GAP, y: 450 });
    expect(at(next, 'b').x).toBe(200 + GAP + 900 + APART);
    expect(order(next)).toEqual(['new+note+photo', 'b']);
  });
  it('does not join a copy of many things with the last one of them', () => {
    const nodes = line().map(n => ({ ...n, selected: true })), next = place(nodes, line().map(n => ({ ...n, id: `${n.id}-copy` })), view(2700, 100, 9000), { copy: true });
    expect(order(next)).toEqual(['a1+a2', 'b', 'c', 'a1-copy+a2-copy', 'b-copy', 'c-copy']);
  });
  it('keeps the arrangement of things added together', () => {
    const next = place([node('a', 0, 0)], [node('x', 500, 500, 100, 100), node('y', 700, 560, 100, 100)], view(200));
    expect(at(next, 'x').x).toBe(400 + GAP);
    expect([at(next, 'y').x - at(next, 'x').x, at(next, 'y').y - at(next, 'x').y]).toEqual([200, 60]);
  });
});

describe('a text that changes size', () => {
  it('pushes what is beside it and what comes after', () => {
    const next = resizeText(line(), 'a1', { width: 1100, height: 200 });
    expect(at(next, 'a1').x).toBe(0);
    expect(at(next, 'a2').x).toBe(1260);
    expect(at(next, 'b').x).toBe(1660 + APART);
    expect(at(resizeText(line(), 'a1', { width: 700, height: 200 }), 'b').x).toBe(2600);
    expect(at(resizeText(next, 'a1', { width: 400, height: 200 }), 'a2').x).toBe(560);
  });
  it('takes the title of a picture along with the picture', () => {
    const nodes = [node('t', 0, 100, 400, 100), node('photo', 560, 0, 800, 300), node('title', 700, -100, 400, 60)];
    const next = resizeText(nodes, 't', { width: 500, height: 100 });
    expect([at(next, 'photo').x, at(next, 'title').x]).toEqual([660, 800]);
  });
  it('stays centered when it is alone or below something', () => {
    expect(at(resizeText([node('a', 0, 0)], 'a', { width: 600, height: 100 }), 'a')).toEqual({ x: -100, y: 50 });
    const nodes = [node('photo', 0, 0, 800, 500), node('title', 200, -120, 400, 80), node('side', 960, -200, 200, 200)];
    const next = resizeText(nodes, 'title', { width: 900, height: 160 });
    expect(at(next, 'title')).toEqual({ x: -50, y: -200 });
    expect(at(next, 'side')).toEqual({ x: 960, y: -200 });
  });
  it('leaves everything alone when it does not exist', () => {
    const nodes = line(); expect(resizeText(nodes, 'x', { width: 1, height: 1 })).toBe(nodes);
  });
});

describe('camera', () => {
  it('uses the same scale for everything and only shrinks what does not fit', () => {
    const stage = { width: 1920, height: 1080 };
    expect(cameraFor({ x: 0, y: 0, width: 300, height: 300 }, stage)).toEqual({ x: 150, y: 150, zoom: 1 });
    expect(cameraFor({ x: 0, y: 0, width: 4000, height: 300 }, stage).zoom).toBeCloseTo(.4128);
    expect(cameraFor({ x: 0, y: 0, width: 300, height: 300 }, { width: 390, height: 700 }).zoom).toBe(.5);
  });
  it('fills the screen while presenting, without making small things huge', () => {
    const stage = { width: 1920, height: 1080 };
    expect(cameraFor({ x: 0, y: 0, width: 860, height: 484 }, stage, CLOSE_UP).zoom).toBeCloseTo(1.785);
    expect(cameraFor({ x: 0, y: 0, width: 100, height: 100 }, stage, CLOSE_UP).zoom).toBe(CLOSE_UP);
    expect(centerOf({ x: 0, y: 0, width: 100, height: 50 })).toEqual({ x: 50, y: 25 });
  });
});
