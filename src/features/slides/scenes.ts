import type { Point, SceneItem, SlideNode } from './types';

/**
 * The panel is an endless line of scenes. Each scene is a screen that keeps its place in the order and
 * everything that was put in it, until someone changes that. Nothing else creates, splits or joins scenes.
 */
export type Box = { x: number; y: number; width: number; height: number };
export type Frame = Box & { id: string };
export type Board = { nodes: SlideNode[]; scenes: SceneItem[] };
type Size = { width: number; height: number };
/** One unit of the panel is one pixel of a Full HD screen. */
export const SCREEN: Size = { width: 1920, height: 1080 };
/** Enough for the scenes beside to stay out of sight while one is being shown. */
export const SCENE_GAP = 800;
export const ELEMENT_GAP = 160;

export const boxOf = (node: SlideNode): Box => ({
  ...node.position,
  width: node.width || Number(node.style?.width) || node.measured?.width || 420,
  height: node.height || Number(node.style?.height) || node.measured?.height || 260,
});
export function boundsOf(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}
/** Whether one covers part of the other, or is closer to it than `room`. */
export const touching = (a: Box, b: Box, room = 0) => a.x < b.x + b.width + room && b.x < a.x + a.width + room && a.y < b.y + b.height + room && b.y < a.y + a.height + room;
export const centerOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
export const shift = (node: SlideNode, x: number, y = 0): SlideNode => x || y ? { ...node, position: { x: node.position.x + x, y: node.position.y + y } } : node;

// --- Where the scenes are
/** The screen of each scene. The middle of all of them is at height zero. */
export function framesOf(scenes: SceneItem[]): Frame[] {
  let x = 0;
  return scenes.map(({ id, scale = 1 }) => {
    const width = SCREEN.width * scale, height = SCREEN.height * scale, frame = { id, x, y: -height / 2, width, height };
    x += width + SCENE_GAP;
    return frame;
  });
}
/** The scene that is at this point of the line, or the closest one. */
export function sceneAt(frames: Box[], x: number): number {
  const away = (f: Box) => Math.max(f.x - x, 0, x - f.x - f.width);
  return frames.reduce((best, f, i) => away(f) < away(frames[best]) ? i : best, 0);
}
/** What is in each scene. */
export function contentsOf({ nodes, scenes }: Board): SlideNode[][] {
  const frames = framesOf(scenes), lists = scenes.map((): SlideNode[] => []);
  nodes.forEach(n => lists[sceneAt(frames, centerOf(boxOf(n)).x)].push(n));
  return lists;
}
/** What is in one scene, with the positions counted from its middle. */
export const insideOf = (board: Board, index: number) => {
  const { x } = centerOf(framesOf(board.scenes)[index]);
  return contentsOf(board)[index].map(n => shift(n, -x));
};

// --- Changing the scenes. Each element goes wherever its scene goes.
function follow({ nodes, scenes }: Board, next: SceneItem[]): Board {
  const before = framesOf(scenes), after = new Map(framesOf(next).map(f => [f.id, centerOf(f).x]));
  return { scenes: next, nodes: nodes.flatMap(n => {
    const from = before[sceneAt(before, centerOf(boxOf(n)).x)], to = after.get(from.id);
    return to === undefined ? [] : [shift(n, to - centerOf(from).x)];
  }) };
}
export const newScene = (): SceneItem => ({ id: crypto.randomUUID() });
export const addScene = (board: Board, index: number, scene = newScene()): Board => follow(board, [...board.scenes.slice(0, index), scene, ...board.scenes.slice(index)]);
/** There is always a scene to work on: without the last one, an empty one takes its place. */
export const removeScene = (board: Board, index: number): Board => follow(board, board.scenes.length > 1 ? board.scenes.filter((_, i) => i !== index) : [newScene()]);
export function moveScene(board: Board, from: number, to: number): Board {
  const scenes = [...board.scenes], [moved] = scenes.splice(from, 1);
  if (!moved || from === to || to < 0 || to > scenes.length) return board;
  scenes.splice(to, 0, moved);
  return follow(board, scenes);
}
/** The copy comes right after the scene. */
export const duplicateScene = (board: Board, index: number): Board => fill(addScene(board, index + 1, { ...board.scenes[index], ...newScene() }), index + 1, insideOf(board, index).map(n => ({ ...n, id: crypto.randomUUID() })));
/** Everything in the next scene comes to this one, beside what is already here. */
export function joinNext(board: Board, index: number): Board {
  if (!board.scenes[index + 1]) return board;
  return place(removeScene(board, index + 1), index, contentsOf(board)[index + 1]);
}
/** One scene for each of these elements, in the order they are in, where they were. */
export function separate(board: Board, ids: Set<string>): Board {
  const items = board.nodes.filter(n => ids.has(n.id)).sort((a, b) => boxOf(a).x - boxOf(b).x), lists = contentsOf(board);
  if (items.length < 2) return board;
  const index = lists.findIndex(list => list.includes(items[0])), stays = lists[index].every(n => ids.has(n.id));
  return items.reduce((all, item, i) => {
    const at = index + i + (stays ? 0 : 1);
    return place(at === index ? all : addScene(all, at), at, [item]);
  }, without(board, ids));
}

// --- Changing what is in a scene
/** How many times bigger than the screen a scene has to be for all of this to be in it. */
function reach(inside: SlideNode[]): number {
  const far = (from: number, size: number) => 2 * Math.max(-from, from + size);
  return Math.max(0, ...inside.map(boxOf).map(b => Math.max(far(b.x, b.width) / SCREEN.width, far(b.y, b.height) / SCREEN.height)));
}
/** The scene, bigger if something that has to be in it would be left out, and with its normal size again once that is enough. */
export function sized({ id, scale: old = 1 }: SceneItem, inside: SlideNode[], fit = inside): SceneItem {
  const size = (items: SlideNode[]) => { const needed = reach(items); return needed > 1.001 ? Math.ceil(needed * 1.04 * 20) / 20 : 1; };
  const scale = Math.max(size(fit), Math.min(old, size(inside)));
  return scale > 1 ? { id, scale } : { id };
}
/**
 * Set what is in a scene, with the positions counted from its middle. For what is in `fit` to be whole on the screen
 * the scene gets bigger if it has to, and the others make room. Anything else may be left partly out by hand.
 */
export function fill(board: Board, index: number, inside: SlideNode[], fit: SlideNode[] = []): Board {
  const old = new Set(contentsOf(board)[index].map(n => n.id)), others = board.nodes.filter(n => !old.has(n.id));
  const scenes = board.scenes.map((s, i) => i === index ? sized(s, inside, fit) : s), { x } = centerOf(framesOf(scenes)[index]);
  const next = new Map([...follow({ ...board, nodes: others }, scenes).nodes, ...inside.map(n => shift(n, x))].map(n => [n.id, n]));
  // Whatever was there keeps its place in the list, so that players are not taken out of the page and put back.
  const kept = board.nodes.flatMap(n => next.get(n.id) ?? []), known = new Set(kept.map(n => n.id));
  return { scenes, nodes: [...kept, ...[...next.values()].filter(n => !known.has(n.id))] };
}
/** What is in a scene, without the things as big as its screen, which are its background. */
const frontOf = (frame: Size, inside: SlideNode[]) => inside.filter(n => boxOf(n).width < frame.width * .8 || boxOf(n).height < frame.height * .8);
/** Take elements out. The scenes that were bigger because of them get their size back. */
export const without = (board: Board, ids: Set<string>): Board => board.scenes.reduce((all, { scale }, i) => scale ? fill(all, i, insideOf(all, i)) : all, { ...board, nodes: board.nodes.filter(n => !ids.has(n.id)) } as Board);
/** Whether what is in a scene still is a row in the middle of it, as it is when nobody moved anything. */
export function isRow(board: Board, index: number): boolean {
  const boxes = frontOf(framesOf(board.scenes)[index], insideOf(board, index)).map(boxOf), all = boundsOf(boxes);
  return !all || Math.abs(centerOf(all).x) < 3 && boxes.every(b => Math.abs(centerOf(b).y) < 3);
}
/**
 * Put new elements in a scene, without covering anything: in the middle of an empty one, or beside what is there.
 * A row stays in the middle, together with the new ones; what someone arranged by hand stays where it is.
 */
export function place(board: Board, index: number, items: SlideNode[], row = isRow(board, index)): Board {
  const own = boundsOf(items.map(boxOf));
  if (!own) return board;
  const frame = framesOf(board.scenes)[index], here = insideOf(board, index), front = frontOf(frame, here), all = boundsOf(front.map(boxOf));
  const back = here.filter(n => !front.includes(n)), put = (x: number, y: number) => items.map(n => shift(n, x - own.x, y - own.y));
  if (!all) { const alone = put(-own.width / 2, -own.height / 2); return fill(board, index, [...here, ...alone], alone); }
  const middle = centerOf(all), spot = row ? null : freeSpot(frame, front.map(boxOf), own);
  if (spot) return fill(board, index, [...here, ...put(spot.x, spot.y)]);
  const gap = [ELEMENT_GAP, ELEMENT_GAP / 2].find(g => all.width + g + own.width <= frame.width * .94) ?? ELEMENT_GAP, left = -(all.width + gap + own.width) / 2;
  const line = [...front.map(n => shift(n, left - all.x, -middle.y)), ...put(left + all.width + gap, -own.height / 2)];
  return fill(board, index, [...back, ...line], line);
}
/** Room for something of this size inside the screen: beside what is there, or else in the hole closest to the middle. */
function freeSpot(frame: Size, taken: Box[], own: Size): Point | null {
  const all = boundsOf(taken)!, middle = centerOf(all), limit = { x: frame.width / 2 - 30, y: frame.height / 2 - 30 };
  if (own.width > limit.x * 2 || own.height > limit.y * 2) return null;
  const within = (value: number, max: number, size: number) => Math.max(-max, Math.min(max - size, value));
  const fits = (p: Point) => p.x >= -limit.x && p.x + own.width <= limit.x && p.y >= -limit.y && p.y + own.height <= limit.y;
  const x = within(middle.x - own.width / 2, limit.x, own.width), y = within(middle.y - own.height / 2, limit.y, own.height);
  for (const gap of [ELEMENT_GAP, ELEMENT_GAP / 2, ELEMENT_GAP / 4]) {
    const beside = [{ x: all.x + all.width + gap, y }, { x: all.x - gap - own.width, y }, { x, y: all.y + all.height + gap }, { x, y: all.y - gap - own.height }].find(fits);
    if (beside) return beside;
  }
  const free = (p: Point) => !taken.some(b => touching({ ...own, ...p }, b, 24));
  let best: Point | null = null;
  const far = (p: Point) => Math.hypot(p.x + own.width / 2, p.y + own.height / 2);
  for (let px = -limit.x; px + own.width <= limit.x; px += 40) for (let py = -limit.y; py + own.height <= limit.y; py += 40) {
    const spot = { x: px, y: py };
    if ((!best || far(spot) < far(best)) && free(spot)) best = spot;
  }
  return best;
}
/** A text that changes size stays beside its neighbours, and grows to the side that is free. */
export function resized(node: SlideNode, size: Size, others: Box[]): SlideNode {
  const old = boxOf(node), beside = others.filter(b => b.y < old.y + old.height && b.y + b.height > old.y), stacked = others.filter(b => b.x < old.x + old.width && b.x + b.width > old.x);
  const left = beside.some(b => b.x + b.width <= old.x + 1), right = beside.some(b => b.x >= old.x + old.width - 1);
  const above = stacked.some(b => b.y + b.height <= old.y + 1), below = stacked.some(b => b.y >= old.y + old.height - 1);
  const align = left === right ? { left: 0, center: .5, right: 1 }[node.data.align ?? 'left'] : left ? 0 : 1;
  const position = { x: old.x + (old.width - size.width) * align, y: old.y + (old.height - size.height) * (above === below ? .5 : above ? 0 : 1) };
  return { ...node, position, width: size.width, height: size.height, style: { ...node.style, ...size } };
}
/**
 * How much to correct the place of elements that are moved together, so that they stay on one of these screens:
 * whole, or at least their middle when they are too big for it or do not have to be whole.
 */
export function keepInside(boxes: Box[], frames: Frame[], whole = true): Point[] {
  const frame = frames[sceneAt(frames, centerOf(boundsOf(boxes)!).x)];
  /** How far each one can go, to one side and to the other. */
  const reach = (box: Box, { x, y, width, height }: Frame, all: boolean) => ([[box.x, box.width, x, width], [box.y, box.height, y, height]] as const).map(([at, size, from, room]) =>
    all && size <= room ? [from - at, from + room - at - size] : [from - at - size / 2, from + room - at - size / 2]);
  const correct = (list: Box[], on: Frame, all: boolean) => {
    const reaches = list.map(box => reach(box, on, all)), [x, y] = [0, 1].map(axis => [Math.max(...reaches.map(r => r[axis][0])), Math.min(...reaches.map(r => r[axis][1]))]);
    return x[0] <= x[1] + .01 && y[0] <= y[1] + .01 ? { x: Math.max(x[0], Math.min(x[1], 0)), y: Math.max(y[0], Math.min(y[1], 0)) } : null;
  };
  const together = correct(boxes, frame, whole) ?? correct(boxes, frame, false);
  // Elements that were in different scenes stay each in its own.
  return boxes.map(box => together ?? correct([box], frames[sceneAt(frames, centerOf(box).x)], whole)!);
}

/** The first scene that is not the same in both, to show what was just undone. */
export function changedScene(before: Board, after: Board): number {
  const look = (board: Board) => new Map(board.scenes.map((s, i) => [s.id, JSON.stringify([s.scale, insideOf(board, i).map(({ id, position, data, width, height, zIndex }) => [id, Math.round(position.x), Math.round(position.y), data, width, height, zIndex])])]));
  const old = look(before), now = look(after);
  return after.scenes.findIndex(s => old.get(s.id) !== now.get(s.id));
}

// --- What is seen
/** While presenting, a scene grows up to this many times to fill the screen. */
export const CLOSE_UP = 2.5;
/** What is in a scene, as big as it fits, with room around it. */
export const cameraFor = (box: Box, stage: Size) => ({ ...centerOf(box), zoom: Math.max(.005, Math.min(CLOSE_UP, stage.width * .86 / box.width, stage.height * .8 / box.height)) });
/** The whole screen of a scene, for editing. `bar` is the height that is covered at the top. */
export function wholeScene(frame: Box, stage: Size, bar = 0) {
  const room = Math.min(18, stage.width / 40), zoom = Math.max(.005, Math.min((stage.width - room * 2) / frame.width, (stage.height - bar - room * 2) / frame.height)), { x, y } = centerOf(frame);
  return { x, y: y - bar / 2 / zoom, zoom };
}

const KINDS: Record<string, string> = { image: 'Imagem', video: 'Vídeo', emoji: 'Emoji', logo: 'Logo', drawing: 'Desenho', shape: 'Fundo' };
/** What a scene is called: its first words, or what it shows. */
export function sceneTitle(nodes: SlideNode[]): string {
  if (!nodes.length) return 'vazia';
  const items = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x), text = items.find(n => n.data.kind === 'text' && n.data.text?.trim());
  const words = text?.data.text?.trim().replace(/\s+/g, ' ') ?? '';
  return words ? words.length > 48 ? `${words.slice(0, 47).trimEnd()}…` : words : KINDS[(items.find(n => n.data.kind !== 'shape') ?? items[0]).data.kind] ?? '';
}
