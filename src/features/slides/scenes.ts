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

/** Scenes in reading order: left to right, then the row below. */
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
  const rows: Scene[][] = [];
  for (const scene of scenes.sort((a, b) => a.box.y - b.box.y)) {
    const { y } = centerOf(scene.box);
    const row = rows.find(([lead]) => y >= lead.box.y && y <= lead.box.y + lead.box.height);
    if (row) row.push(scene); else rows.push([scene]);
  }
  return rows.flatMap(row => row.sort((a, b) => a.box.x - b.box.x));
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
/** Put all scenes on one line, in reading order, without touching what is inside them. */
export function lineUpScenes(nodes: SlideNode[]): SlideNode[] {
  const scenes = findScenes(nodes);
  if (scenes.length < 2) return nodes;
  const { y } = centerOf(scenes[0].box);
  let x = scenes[0].box.x;
  const moves = new Map<string, { x: number; y: number }>();
  for (const { ids, box } of scenes) {
    const move = { x: x - box.x, y: y - centerOf(box).y };
    ids.forEach(id => moves.set(id, move));
    x += box.width + SCENE_GAP;
  }
  return nodes.map(n => { const m = moves.get(n.id)!; return m.x || m.y ? { ...n, position: { x: n.position.x + m.x, y: n.position.y + m.y } } : n; });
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
  const row = lineAt(findScenes(nodes), at.y);
  const next = row.filter(s => centerOf(s.box).x >= at.x), previous = row.filter(s => centerOf(s.box).x < at.x).pop();
  const y = row.length ? centerOf(row[0].box).y : at.y;
  const x = previous ? previous.box.x + previous.box.width + SCENE_GAP : next.length ? next[0].box.x - SCENE_GAP - width : at.x - width / 2;
  const missing = next.length ? Math.max(0, x + width + SCENE_GAP - next[0].box.x) : 0;
  const moving = new Set(next.flatMap(s => [...s.ids]));
  return [...nodes.map(n => missing && moving.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x + missing } } : n), { ...node, width, height, position: { x, y: y - height / 2 } }];
}
/** The scenes that share a line with this height. */
export const lineAt = (scenes: Scene[], y: number) => {
  const near = scenes.filter(s => Math.abs(centerOf(s.box).y - y) <= Math.max(SAME_SCENE, s.box.height / 2));
  return near.length ? near : scenes.slice(-1);
};
/** Swap a scene with the one before or after it. */
export function moveScene(nodes: SlideNode[], index: number, step: -1 | 1): SlideNode[] {
  const scenes = findScenes(nodes), a = scenes[Math.min(index, index + step)], b = scenes[Math.max(index, index + step)];
  if (!a || !b || a === b) return nodes;
  const ya = centerOf(a.box).y, yb = centerOf(b.box).y, sameLine = b.box.x >= a.box.x + a.box.width;
  const toA = { x: a.box.x - b.box.x, y: ya - yb };
  const toB = { x: sameLine ? b.box.x + b.box.width - a.box.width - a.box.x : b.box.x - a.box.x, y: yb - ya };
  return nodes.map(n => { const m = a.ids.has(n.id) ? toB : b.ids.has(n.id) ? toA : null; return m ? { ...n, position: { x: n.position.x + m.x, y: n.position.y + m.y } } : n; });
}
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
