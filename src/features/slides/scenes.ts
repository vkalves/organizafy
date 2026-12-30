import { drawingNode, type SlideNode } from './types';

/**
 * A scene is a group of elements that are close to each other on the endless panel. Nobody has to
 * create or name one: leaving empty space between things is enough, and old panels work as they are.
 */
export type Box = { x: number; y: number; width: number; height: number };
export type Scene = { ids: Set<string>; box: Box };
export const ELEMENT_GAP = 160;
export const SCENE_GAP = 1200;
/** Elements closer than this are part of the same scene. */
export const SAME_SCENE = 600;
/** One unit of the panel is one pixel of a Full HD screen, so every scene is shown at the same scale. */
const SCREEN = { width: 1920, height: 1080 };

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
export const centerOf = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const gap = (a: Box, b: Box) => Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);

/**
 * Scenes from left to right, whatever their height. Only scenes placed one below the other make another
 * row, and the distance between those tells how far apart the rows are.
 */
export function rowsOf(scenes: Scene[]): Scene[][] {
  const middle = (s: Scene) => centerOf(s.box).y, byHeight = [...scenes].sort((a, b) => middle(a) - middle(b));
  const stacked = (a: Box, b: Box) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > Math.min(a.width, b.width) / 2;
  const between = Math.min(Infinity, ...byHeight.flatMap((a, i) => byHeight.slice(i + 1).filter(b => stacked(a.box, b.box)).map(b => middle(b) - middle(a))));
  const rows: Scene[][] = [];
  for (const scene of byHeight) {
    const row = rows[rows.length - 1];
    if (row && middle(scene) - middle(row[0]) < between * .6) row.push(scene); else rows.push([scene]);
  }
  return rows.map(row => row.sort((a, b) => centerOf(a.box).x - centerOf(b.box).x));
}
/** Scenes in the order they are presented: left to right, then the row below. */
export function findScenes(nodes: SlideNode[]): Scene[] {
  const items = nodes.map(node => ({ id: node.id, box: boxOf(node) }));
  const left = new Set(items);
  const scenes: Scene[] = [];
  while (left.size) {
    const [first] = left;
    left.delete(first);
    const group = [first];
    for (let i = 0; i < group.length; i++) for (const other of left) if (gap(group[i].box, other.box) <= SAME_SCENE) { left.delete(other); group.push(other); }
    scenes.push({ ids: new Set(group.map(g => g.id)), box: boundsOf(group.map(g => g.box))! });
  }
  return rowsOf(scenes).flat();
}

/** After a scene grows, move the following ones so that they keep their distance. */
export function keepDistance(nodes: SlideNode[], before: Scene[]): SlideNode[] {
  const shift = new Map<string, number>();
  let right: number | null = null;
  before.forEach((scene, i) => {
    const box = boundsOf(nodes.filter(n => scene.ids.has(n.id)).map(boxOf));
    if (!box) return;
    const old = before[i - 1]?.box;
    const between = old ? scene.box.x - old.x - old.width : -1;
    const missing = right !== null && between >= 0 ? Math.max(0, right + Math.min(SCENE_GAP, between) - box.x) : 0;
    if (missing) scene.ids.forEach(id => shift.set(id, missing));
    right = box.x + missing + box.width;
  });
  return shift.size ? nodes.map(n => shift.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x + shift.get(n.id)! } } : n) : nodes;
}
/** Add an element at the end of a scene, on its center line. */
export function appendTo(nodes: SlideNode[], scene: Scene, node: SlideNode): SlideNode[] {
  const { width, height } = boxOf(node);
  const position = { x: scene.box.x + scene.box.width + ELEMENT_GAP, y: centerOf(scene.box).y - height / 2 };
  const scenes = findScenes(nodes).map(s => [...scene.ids].some(id => s.ids.has(id)) ? { ...s, ids: new Set([...s.ids, node.id]) } : s);
  return keepDistance([...nodes, { ...node, width, height, position }], scenes);
}
/** Change the size of an element and move what is beside it, so nothing ends up on top of the other. */
export function resizeInScene(nodes: SlideNode[], id: string, size: { width: number; height: number }, data?: Partial<SlideNode['data']>): SlideNode[] {
  const target = nodes.find(n => n.id === id);
  if (!target) return nodes;
  const old = boxOf(target), scenes = findScenes(nodes), scene = scenes.find(s => s.ids.has(id))!;
  const grown = size.width - old.width;
  const others = nodes.filter(n => n.id !== id && scene.ids.has(n.id)).map(boxOf);
  const alone = !others.some(b => b.y < old.y + old.height && b.y + b.height > old.y);
  const stacked = others.filter(b => b.x < old.x + old.width && b.x + b.width > old.x);
  const above = stacked.some(b => b.y + b.height <= old.y + 1), below = stacked.some(b => b.y >= old.y + old.height - 1);
  // Grow away from the neighbours: from the middle when alone or in a column, upwards when there is something below.
  const centered = alone || above || below;
  const position = { x: centered ? old.x - grown / 2 : old.x, y: old.y + (old.height - size.height) * (above === below ? .5 : below ? 1 : 0) };
  return keepDistance(nodes.map(n => {
    if (n.id === id) return { ...n, position, width: size.width, height: size.height, style: { ...n.style, ...size }, data: { ...n.data, ...data } };
    const box = boxOf(n);
    const beside = scene.ids.has(n.id) && box.x >= old.x + old.width - 1 && box.y < old.y + old.height && box.y + box.height > old.y;
    return beside && grown && !centered ? { ...n, position: { ...n.position, x: n.position.x + grown } } : n;
  }), scenes);
}
/** A new text starts with a sample sentence. Give back the space that the final words did not need. */
export function closeGap(nodes: SlideNode[], id: string, unused: number): SlideNode[] {
  const scenes = findScenes(nodes), scene = scenes.find(s => s.ids.has(id));
  if (!scene || unused <= 0) return nodes;
  const { box } = scene, line = lineAt(scenes, centerOf(box).y), i = line.indexOf(scene);
  const room = (from: Box, to: Box) => Math.max(0, to.x - from.x - from.width - SCENE_GAP);
  const own = scene.ids.size === 1 && i > 0 ? Math.min(unused / 2, room(line[i - 1].box, box)) : 0;
  const rest = own + (line[i + 1] ? Math.min(scene.ids.size === 1 ? unused / 2 : unused, room(box, line[i + 1].box)) : 0);
  const moves = new Map([...[...scene.ids].map(n => [n, own] as const), ...line.slice(i + 1).flatMap(s => [...s.ids].map(n => [n, rest] as const))]);
  return nodes.map(n => moves.get(n.id) ? { ...n, position: { ...n.position, x: n.position.x - moves.get(n.id)! } } : n);
}
/** One element beside the other, or one below the other, all sharing the same center line. */
export function lineUp(nodes: SlideNode[], ids: Set<string>, axis: 'x' | 'y'): SlideNode[] {
  const items = nodes.filter(n => ids.has(n.id));
  const bounds = boundsOf(items.map(boxOf));
  if (!bounds || items.length < 2) return nodes;
  const size = axis === 'x' ? 'width' : 'height', other = axis === 'x' ? 'y' : 'x', otherSize = axis === 'x' ? 'height' : 'width';
  const distance = axis === 'x' ? ELEMENT_GAP : 48, middle = centerOf(bounds);
  let at = middle[axis] - (items.reduce((sum, n) => sum + boxOf(n)[size], 0) + distance * (items.length - 1)) / 2;
  const positions = new Map(items.sort((a, b) => a.position[axis] - b.position[axis]).map(n => {
    const box = boxOf(n), position = { [axis]: at, [other]: middle[other] - box[otherSize] / 2 } as { x: number; y: number };
    at += box[size] + distance;
    return [n.id, position];
  }));
  return nodes.map(n => positions.has(n.id) ? { ...n, position: positions.get(n.id)! } : n);
}
/** Put all scenes on one line, in this order, at the usual distance, without touching what is inside them. */
function inLine(nodes: SlideNode[], scenes: Scene[], start: Box): SlideNode[] {
  const { y } = centerOf(start), moves = new Map<string, { x: number; y: number }>();
  let { x } = start;
  for (const { ids, box } of scenes) {
    const move = { x: x - box.x, y: y - centerOf(box).y };
    ids.forEach(id => moves.set(id, move));
    x += box.width + SCENE_GAP;
  }
  return nodes.map(n => { const m = moves.get(n.id); return m && (m.x || m.y) ? { ...n, position: { x: n.position.x + m.x, y: n.position.y + m.y } } : n; });
}
export function lineUpScenes(nodes: SlideNode[]): SlideNode[] {
  const scenes = findScenes(nodes);
  return scenes.length < 2 ? nodes : inLine(nodes, scenes, scenes[0].box);
}
/** Take a scene to another place in the order. Everything ends up on one line, so the order is what is seen. */
export function reorderScenes(nodes: SlideNode[], from: number, to: number): SlideNode[] {
  const scenes = findScenes(nodes), start = scenes[0]?.box, [moved] = scenes.splice(from, 1);
  if (!moved || from === to || to < 0 || to > scenes.length) return nodes;
  scenes.splice(to, 0, moved);
  return inLine(nodes, scenes, start);
}
/** Whether the scenes are one after the other, without big jumps up, down or to the side. */
export function isLinedUp(scenes: Scene[]): boolean {
  return scenes.every(({ box }, i) => {
    const old = scenes[i - 1]?.box;
    return !old || Math.abs(centerOf(box).y - centerOf(scenes[0].box).y) <= 200 && box.x >= old.x + old.width && box.x - old.x - old.width <= SCENE_GAP * 2;
  });
}
/** Bring the next scene close enough to become part of this one, and what comes after it along. */
export function joinNext(nodes: SlideNode[], index: number): SlideNode[] {
  const scenes = findScenes(nodes), scene = scenes[index], next = scenes[index + 1];
  if (!scene || !next) return nodes;
  const x = scene.box.x + scene.box.width + ELEMENT_GAP - next.box.x, y = centerOf(scene.box).y - centerOf(next.box).y;
  const after = new Set(followers(scenes, next).flatMap(s => [...s.ids]));
  return nodes.map(n => next.ids.has(n.id) ? { ...n, position: { x: n.position.x + x, y: n.position.y + y } } : after.has(n.id) && x < 0 ? { ...n, position: { ...n.position, x: n.position.x + x } } : n);
}
/** Delete a scene and close the space it leaves. */
export function withoutScene(nodes: SlideNode[], index: number): SlideNode[] {
  const scenes = findScenes(nodes), scene = scenes[index];
  if (!scene) return nodes;
  const after = followers(scenes, scene), by = after.length ? Math.max(0, after[0].box.x - scene.box.x) : 0, moving = new Set(after.flatMap(s => [...s.ids]));
  return nodes.filter(n => !scene.ids.has(n.id)).map(n => by && moving.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x - by } } : n);
}
/** The scenes that come after this one in the same row. */
export function followers(scenes: Scene[], scene: Scene): Scene[] {
  const row = rowsOf(scenes).find(r => r.includes(scene)) ?? [];
  return row.slice(row.indexOf(scene) + 1);
}

/** While presenting, a scene grows up to this many times to fill the screen. */
export const CLOSE_UP = 2.5;
/** Same scale for all scenes, with room around them: only what would not fit gets smaller. With `closest`, small scenes also grow up to it. */
export function cameraFor(box: Box, stage: { width: number; height: number }, closest?: number) {
  const scale = closest ?? Math.max(.5, Math.min(stage.width / SCREEN.width, stage.height / SCREEN.height));
  return { ...centerOf(box), zoom: Math.max(.02, Math.min(scale, stage.width * .86 / box.width, stage.height * .8 / box.height)) };
}

type OldPage = { id: string; free?: boolean; width: number; height: number; background?: string };
/** Presentations made with separate slides for a short time open as scenes side by side. */
export function openData<T extends { nodes: SlideNode[]; background?: string }>(source: T): T {
  const { pages, ...data } = source as T & { pages?: OldPage[]; theme?: string };
  if (!Array.isArray(pages) || !pages.length) return source;
  const nodes: SlideNode[] = [];
  let x = 0;
  for (const page of pages) {
    const items = source.nodes.filter(n => ((n.data as { page?: string }).page ?? 'board') === page.id);
    if (!items.length) continue;
    const box = page.free ? boundsOf(items.map(boxOf))! : { x: 0, y: 0, width: page.width, height: page.height };
    if (!page.free && page.background) nodes.push({ id: `fundo-${page.id}`, type: 'slide', position: { x, y: -box.height / 2 }, style: { width: box.width, height: box.height }, zIndex: -10000, data: { kind: 'shape', shape: 'rect', color: 'transparent', background: page.background, fontSize: 24 } });
    for (const item of items) {
      const place = boxOf(item), position = { x: x + item.position.x - box.x, y: item.position.y - box.y - box.height / 2 };
      const { page: _page, ...old } = item.data as SlideNode['data'] & { page?: string; list?: string; shape?: string; placeholder?: string };
      if (old.kind === 'shape' && (old.shape === 'arrow' || old.shape === 'line')) {
        const width = Math.max(3, old.strokeWidth ?? 6), tip = { x: position.x + place.width, y: position.y + place.height / 2 }, size = width * 3;
        const line = [[{ x: position.x, y: tip.y }, tip], ...(old.shape === 'arrow' ? [[{ x: tip.x - size, y: tip.y - size * .8 }, tip], [{ x: tip.x - size, y: tip.y + size * .8 }, tip]] : [])];
        nodes.push({ ...drawingNode(line, old.color, width), id: item.id, zIndex: item.zIndex });
      }
      else if (old.kind !== 'image' || old.src) nodes.push({ ...item, position, data: old.kind === 'text' ? { ...old, tight: true, ...(old.list && { text: old.text?.split('\n').map((line, i) => line.trim() ? `${old.list === 'number' ? `${i + 1}.` : '•'} ${line}` : line).join('\n') }) } : old });
    }
    x += box.width + SCENE_GAP;
  }
  return { ...data, nodes } as unknown as T;
}

/** Put an element alone in a new scene at this point of the line, keeping the distance to the neighbours. */
export function startScene(nodes: SlideNode[], node: SlideNode, at: { x: number; y: number }): SlideNode[] {
  const { width, height } = boxOf(node);
  const row = rowAt(findScenes(nodes), at.y);
  const next = row.filter(s => centerOf(s.box).x >= at.x), previous = row.filter(s => centerOf(s.box).x < at.x).pop();
  const beside = previous ?? next[0], y = beside ? centerOf(beside.box).y : at.y;
  const x = previous ? previous.box.x + previous.box.width + SCENE_GAP : next.length ? next[0].box.x - SCENE_GAP - width : at.x - width / 2;
  const missing = next.length ? Math.max(0, x + width + SCENE_GAP - next[0].box.x) : 0;
  const moving = new Set(next.flatMap(s => [...s.ids]));
  return [...nodes.map(n => missing && moving.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x + missing } } : n), { ...node, width, height, position: { x, y: y - height / 2 } }];
}
/** The row that is closest to this height. */
const rowAt = (scenes: Scene[], y: number): Scene[] => {
  const far = (row: Scene[]) => Math.min(...row.map(s => Math.abs(centerOf(s.box).y - y)));
  return rowsOf(scenes).sort((a, b) => far(a) - far(b))[0] ?? [];
};
/** The scenes that share a line with this height. */
export const lineAt = (scenes: Scene[], y: number) => {
  const near = scenes.filter(s => Math.abs(centerOf(s.box).y - y) <= Math.max(SAME_SCENE, s.box.height / 2));
  return near.length ? near : scenes.slice(-1);
};
/** One scene for each selected element, in the order they are in. */
export function separate(nodes: SlideNode[], ids: Set<string>): SlideNode[] {
  const items = nodes.filter(n => ids.has(n.id)).sort((a, b) => a.position.x - b.position.x);
  const bounds = boundsOf(items.map(boxOf));
  if (!bounds || items.length < 2) return nodes;
  const scenes = findScenes(nodes), { y } = centerOf(bounds);
  let x = bounds.x;
  const positions = new Map(items.map(n => { const box = boxOf(n), position = { x, y: y - box.height / 2 }; x += box.width + SCENE_GAP; return [n.id, position]; }));
  return keepDistance(nodes.map(n => positions.has(n.id) ? { ...n, position: positions.get(n.id)! } : n), scenes);
}

const KINDS: Record<string, string> = { image: 'Imagem', video: 'Vídeo', emoji: 'Emoji', logo: 'Logo', drawing: 'Desenho', shape: 'Fundo' };
/** What a scene is called: its first words, or what it shows. */
export function sceneTitle(nodes: SlideNode[]): string {
  const items = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x), text = items.find(n => n.data.kind === 'text' && n.data.text?.trim());
  const words = text?.data.text?.trim().replace(/\s+/g, ' ') ?? '';
  return words ? words.length > 48 ? `${words.slice(0, 47).trimEnd()}…` : words : KINDS[(items.find(n => n.data.kind !== 'shape') ?? items[0])?.data.kind] ?? '';
}
