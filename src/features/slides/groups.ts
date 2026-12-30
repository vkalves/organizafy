import type { SlideNode } from './types';

/**
 * The panel is free and has no end: each thing stays where it was put. While presenting, what is close
 * together is shown together and what is far comes next. Nobody has to create or name anything for that.
 */
export type Box = { x: number; y: number; width: number; height: number };
/** Elements that are close to each other. The groups with the same `line` are side by side. */
export type Group = { ids: Set<string>; box: Box; line: number };
/** Space between things that go together. */
export const GAP = 160;
/** Space between things that are shown one after the other. */
export const APART = 1200;
/** Elements closer than this are shown together. */
const CLOSE = 600;
/** One unit of the panel is one pixel of a Full HD screen, so everything is edited at the same scale. */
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
/** One is over the other, or with less than this space between them. */
export const touching = (a: Box, b: Box, room = 0) => gap(a, b) < room;
export const shift = (node: SlideNode, x: number, y: number): SlideNode => x || y ? { ...node, position: { x: node.position.x + x, y: node.position.y + y } } : node;

/** Left to right, then the line below. */
export function linesOf<T extends { box: Box }>(items: T[]): T[][] {
  const lines: T[][] = [];
  for (const item of [...items].sort((a, b) => a.box.y - b.box.y)) {
    const { y } = centerOf(item.box), line = lines.find(([lead]) => y >= lead.box.y && y <= lead.box.y + lead.box.height);
    if (line) line.push(item); else lines.push([item]);
  }
  return lines.map(line => line.sort((a, b) => a.box.x - b.box.x));
}
/** What is close together, in reading order. */
export function findGroups(nodes: SlideNode[]): Group[] {
  const items = nodes.map(node => ({ id: node.id, box: boxOf(node) }));
  const left = new Set(items);
  const groups: Omit<Group, 'line'>[] = [];
  while (left.size) {
    const [first] = left;
    left.delete(first);
    const group = [first];
    for (let i = 0; i < group.length; i++) for (const other of left) if (gap(group[i].box, other.box) <= CLOSE) { left.delete(other); group.push(other); }
    groups.push({ ids: new Set(group.map(g => g.id)), box: boundsOf(group.map(g => g.box))! });
  }
  return linesOf(groups).flatMap((line, i) => line.map(group => ({ ...group, line: i })));
}
const distance = (box: Box, { x, y }: { x: number; y: number }) => Math.hypot(Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height));
/** The one at this point, or the closest to it. */
export const nearest = <T extends { box: Box }>(all: T[], point: { x: number; y: number }): T | undefined =>
  all.reduce<T | undefined>((best, one) => best && distance(best.box, point) <= distance(one.box, point) ? best : one, undefined);

/** When something gets wider, what comes after it on the line keeps the distance it had. All of it moves together. */
export function widen(nodes: SlideNode[], groups: Group[], ids: Set<string>, from: number, to: number): SlideNode[] {
  const own = groups.find(g => [...ids].some(id => g.ids.has(id)));
  const after = groups.filter(g => g.line === own?.line).flatMap(g => {
    const rest = nodes.filter(n => g.ids.has(n.id) && !ids.has(n.id));
    return g === own ? rest.filter(n => boxOf(n).x >= from - 1) : g.box.x >= from - 1 ? rest : [];
  });
  if (!after.length) return nodes;
  const room = Math.min(...after.map(n => n.position.x)) - from, by = to - from + Math.min(APART, room) - room, moving = new Set(after.map(n => n.id));
  return by > 0 ? nodes.map(n => moving.has(n.id) ? shift(n, by, 0) : n) : nodes;
}
/** The height of the line a group is on: the middle of its main element, so that a title above a picture does not count. */
export function levelOf(group: Group, nodes: SlideNode[]) {
  const [main] = nodes.filter(n => group.ids.has(n.id) && n.data.kind !== 'drawing').map(boxOf).sort((a, b) => b.width * b.height - a.width * a.height);
  return centerOf(main && main.height > group.box.height / 2 ? main : group.box).y;
}
/**
 * Add something where one is looking, without covering anything: beside what is selected or in the middle of the view,
 * or right there when there is nothing around. From far away, where the middle of the view says little, it goes to the end.
 * A copy stays by the original if there is room.
 */
export function place(nodes: SlideNode[], items: SlideNode[], view: Box, { faraway = false, copy = false } = {}): SlideNode[] {
  const own = boundsOf(items.map(boxOf));
  if (!own) return nodes;
  const { width, height } = own, groups = findGroups(nodes), middle = centerOf(view);
  const chosen = nodes.filter(n => n.selected && touching(boxOf(n), view)), closest = nearest(groups, middle);
  const near = closest && distance(closest.box, middle) < view.width * .35 ? closest : undefined;
  const group = chosen.length ? groups.filter(g => chosen.some(n => g.ids.has(n.id))).pop() : faraway ? undefined : near;
  /** Put it there, or to the right of what is in the way and is not going to give room. */
  const put = (after: Group[], x: number, level: number, make: (right: number) => SlideNode[]) => {
    const others = nodes.filter(n => !after.some(g => g.ids.has(n.id))).map(boxOf), y = level - height / 2;
    for (let hit: Box | undefined; (hit = others.find(b => touching(b, { x, y, width, height }, 40)));) x = hit.x + hit.width + GAP;
    return [...make(x + width), ...items.map(n => shift(n, x - own.x, y - own.y))];
  };
  if (group) {
    const { box } = group, right = box.x + box.width;
    const seen = boundsOf(chosen.map(boxOf)) ?? nearest(nodes.filter(n => group.ids.has(n.id)).map(n => ({ box: boxOf(n) })), middle)!.box, end = seen.x + seen.width, { x, y } = centerOf(seen);
    const after = groups.filter(g => g.line === group.line && g.box.x >= right - 1), space = findGroups(items).length > 1 ? APART : GAP;
    // When the end of a long row cannot be seen, it goes below or above what is being looked at.
    const spots = [...(copy && chosen.length ? [{ x: end + space, y: y - height / 2 }] : []),
      ...(right > end && right > view.x + view.width ? [seen.y + seen.height + 80, seen.y - height - 80].map(top => ({ x: x - width / 2, y: top })) : [])];
    const spot = spots.find(s => !nodes.some(n => !after.some(g => g.ids.has(n.id)) && touching(boxOf(n), { ...s, width, height }, 40)));
    if (spot) return [...widen(nodes, groups, group.ids, right, Math.max(right, spot.x + width)), ...items.map(n => shift(n, spot.x - own.x, spot.y - own.y))];
    return put(after, right + space, levelOf(group, nodes), to => widen(nodes, groups, group.ids, right, to));
  }
  // On the line that can be seen, if there is one, and never so close to the others that they would be shown together.
  const level = (g: Group) => levelOf(g, nodes), off = (g: Group) => Math.abs(level(g) - middle.y);
  const lead = faraway && near ? near : groups.filter(g => off(g) <= view.height / 2).sort((a, b) => off(a) - off(b))[0];
  const line = groups.filter(g => g.line === lead?.line), at = faraway && near ? Infinity : middle.x;
  const before = line.filter(g => centerOf(g.box).x < at), after = line.filter(g => centerOf(g.box).x >= at);
  const start = Math.max(...before.map(g => g.box.x + g.box.width)) + APART;
  return put(after, at === Infinity ? start : Math.max(start, at - width / 2), lead ? level(lead) : middle.y, to => {
    const by = to + APART - Math.min(...after.map(g => g.box.x));
    return by > 0 ? nodes.map(n => after.some(g => g.ids.has(n.id)) ? shift(n, by, 0) : n) : nodes;
  });
}
/** Change the size of a text and move what is beside it, so nothing ends up on top of the other. */
export function resizeText(nodes: SlideNode[], id: string, size: { width: number; height: number }, data?: Partial<SlideNode['data']>): SlideNode[] {
  const target = nodes.find(n => n.id === id);
  if (!target) return nodes;
  const old = boxOf(target), end = old.x + old.width, grown = size.width - old.width, groups = findGroups(nodes), group = groups.find(g => g.ids.has(id))!;
  const others = nodes.filter(n => n.id !== id && group.ids.has(n.id)), beside = (n: SlideNode) => { const b = boxOf(n); return b.y < old.y + old.height && b.y + b.height > old.y; };
  const stacked = others.map(boxOf).filter(b => b.x < end && b.x + b.width > old.x);
  const above = stacked.some(b => b.y + b.height <= old.y + 1), below = stacked.some(b => b.y >= old.y + old.height - 1);
  // Grow away from the neighbours: from the middle when alone or in a column, upwards when there is something below.
  const centered = !others.some(beside) || above || below, after = centered ? [] : others.filter(n => boxOf(n).x >= end - 1);
  const position = { x: centered ? old.x - grown / 2 : old.x, y: old.y + (old.height - size.height) * (above === below ? .5 : below ? 1 : 0) };
  const along = new Set(after.some(beside) ? after.map(n => n.id) : []);
  const next = nodes.map(n => n.id === id ? { ...n, position, width: size.width, height: size.height, style: { ...n.style, ...size }, data: { ...n.data, ...data } } : along.has(n.id) ? shift(n, grown, 0) : n);
  const now = boundsOf(next.filter(n => group.ids.has(n.id)).map(boxOf))!;
  return widen(next, groups, group.ids, group.box.x + group.box.width, now.x + now.width);
}

/** While presenting, something small grows up to this many times to fill the screen. */
export const CLOSE_UP = 2.5;
/** The same scale for everything, with room around it: only what would not fit gets smaller. With `closest`, small things also grow up to it. */
export function cameraFor(box: Box, stage: { width: number; height: number }, closest?: number) {
  const scale = closest ?? Math.max(.5, Math.min(stage.width / SCREEN.width, stage.height / SCREEN.height));
  return { ...centerOf(box), zoom: Math.max(.02, Math.min(scale, stage.width * .86 / box.width, stage.height * .8 / box.height)) };
}
