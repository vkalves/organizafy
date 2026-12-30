import { boundsOf, boxOf, centerOf, framesOf, sceneAt, SCENE_GAP, shift, sized, type Box } from './scenes';
import { drawingNode, type SceneItem, type SlideData, type SlideNode } from './types';

/** Scenes used to be guessed: elements closer than this were in the same one. */
const SAME_SCENE = 600;
type Group = { nodes: SlideNode[]; box: Box };
type OldPage = { id: string; free?: boolean; width: number; height: number; background?: string };
export type OpenData = SlideData & { scenes: SceneItem[] };

/** Any presentation that was ever saved, with its scenes in line. Opening it again gives the same result. */
export function openData(source: SlideData): OpenData {
  const { pages, ...data } = source as SlideData & { pages?: OldPage[]; theme?: string };
  const known = knownScenes(data);
  if (known) return { ...data, scenes: known };
  const groups = Array.isArray(pages) && pages.length ? fromPages(source.nodes, pages) : inOrder(byDistance(source.nodes));
  const middle = groups.map(g => g.nodes.map(n => shift(n, -centerOf(g.box).x, -centerOf(g.box).y)));
  const scenes = groups.length ? middle.map((nodes, i) => sized({ id: `cena-${i + 1}` }, nodes)) : [{ id: 'cena-1' }];
  const frames = framesOf(scenes);
  return { ...data, scenes, nodes: middle.flatMap((nodes, i) => nodes.map(n => shift(n, centerOf(frames[i]).x))) };
}
/** The saved scenes, unless the elements are not where they should be: an old copy of the page may have moved them. */
function knownScenes({ scenes, nodes }: SlideData): SceneItem[] | null {
  if (!Array.isArray(scenes) || !scenes.length || scenes.some(s => typeof s?.id !== 'string') || new Set(scenes.map(s => s.id)).size < scenes.length) return null;
  const clean = scenes.map(({ id, scale }) => Number(scale) > 1 ? { id, scale: Math.min(100, Number(scale)) } : { id }), frames = framesOf(clean);
  const inPlace = nodes.every(n => {
    const { x, y } = centerOf(boxOf(n)), frame = frames[sceneAt(frames, x)];
    return x >= frame.x - SCENE_GAP / 2 && x <= frame.x + frame.width + SCENE_GAP / 2 && Math.abs(y) <= frame.height;
  });
  return inPlace ? clean : null;
}

function byDistance(nodes: SlideNode[]): Group[] {
  const gap = (a: Box, b: Box) => Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);
  const left = new Set(nodes), groups: Group[] = [];
  while (left.size) {
    const [first] = left, group = [first];
    left.delete(first);
    for (let i = 0; i < group.length; i++) for (const other of left) if (gap(boxOf(group[i]), boxOf(other)) <= SAME_SCENE) { left.delete(other); group.push(other); }
    const ids = new Set(group);
    groups.push({ nodes: nodes.filter(n => ids.has(n)), box: boundsOf(group.map(boxOf))! });
  }
  return groups;
}
/**
 * From left to right, whatever their height. Only scenes placed one below the other make another row, and the
 * distance between those tells how far apart the rows are.
 */
function inOrder(groups: Group[]): Group[] {
  const middle = (g: Group) => centerOf(g.box).y, byHeight = [...groups].sort((a, b) => middle(a) - middle(b));
  const stacked = (a: Box, b: Box) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > Math.min(a.width, b.width) / 2;
  const between = Math.min(Infinity, ...byHeight.flatMap((a, i) => byHeight.slice(i + 1).filter(b => stacked(a.box, b.box)).map(b => middle(b) - middle(a))));
  const rows: Group[][] = [];
  for (const group of byHeight) {
    const row = rows[rows.length - 1];
    if (row && middle(group) - middle(row[0]) < between * .6) row.push(group); else rows.push([group]);
  }
  return rows.flatMap(row => row.sort((a, b) => centerOf(a.box).x - centerOf(b.box).x));
}
/** For a short time, presentations were made of separate slides. Each one is a scene. */
function fromPages(all: SlideNode[], pages: OldPage[]): Group[] {
  return pages.flatMap(page => {
    const items = all.filter(n => ((n.data as { page?: string }).page ?? 'board') === page.id);
    if (!items.length) return [];
    const box = page.free ? boundsOf(items.map(boxOf))! : { x: 0, y: 0, width: page.width, height: page.height }, nodes: SlideNode[] = [];
    if (!page.free && page.background) nodes.push({ id: `fundo-${page.id}`, type: 'slide', position: { x: 0, y: 0 }, style: { width: box.width, height: box.height }, zIndex: -10000, data: { kind: 'shape', shape: 'rect', color: 'transparent', background: page.background, fontSize: 24 } });
    for (const item of items) {
      const { page: _page, ...old } = item.data as SlideNode['data'] & { page?: string; list?: string }, at = boxOf(item);
      if (old.kind === 'shape' && (old.shape === 'arrow' || old.shape === 'line')) {
        const width = Math.max(3, old.strokeWidth ?? 6), tip = { x: at.x + at.width, y: at.y + at.height / 2 }, size = width * 3;
        const line = [[{ x: at.x, y: tip.y }, tip], ...(old.shape === 'arrow' ? [[{ x: tip.x - size, y: tip.y - size * .8 }, tip], [{ x: tip.x - size, y: tip.y + size * .8 }, tip]] : [])];
        nodes.push({ ...drawingNode(line, old.color, width), id: item.id, zIndex: item.zIndex });
      } else if (old.kind === 'text') {
        const { list, ...text } = old;
        nodes.push({ ...item, data: { ...text, tight: true, ...(list && { text: text.text?.split('\n').map((line, i) => line.trim() ? `${list === 'number' ? `${i + 1}.` : '•'} ${line}` : line).join('\n') }) } });
      } else if (old.kind !== 'image' || old.src) nodes.push({ ...item, data: old });
    }
    return [{ nodes, box }];
  });
}
