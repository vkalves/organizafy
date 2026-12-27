export type Box = { x: number; y: number; width: number; height: number };
export type Guide = { axis: 'x' | 'y'; at: number; from: number; to: number };

const edges = (box: Box, axis: 'x' | 'y') => axis === 'x' ? [box.x, box.x + box.width / 2, box.x + box.width] : [box.y, box.y + box.height / 2, box.y + box.height];

/** Closest alignment between the moving box and the slide or its other elements. */
export function snapBox(moving: Box, others: Box[], threshold: number) {
  const guides: Guide[] = [];
  const delta = { x: 0, y: 0 };
  for (const axis of ['x', 'y'] as const) {
    let best: { distance: number; at: number; other: Box } | null = null;
    for (const other of others) for (const at of edges(other, axis)) for (const own of edges(moving, axis)) {
      const distance = at - own;
      if (Math.abs(distance) <= threshold && (!best || Math.abs(distance) < Math.abs(best.distance))) best = { distance, at, other };
    }
    if (!best) continue;
    delta[axis] = best.distance;
    const cross = axis === 'x' ? 'y' : 'x', size = axis === 'x' ? 'height' : 'width';
    guides.push({ axis, at: best.at, from: Math.min(moving[cross], best.other[cross]), to: Math.max(moving[cross] + moving[size], best.other[cross] + best.other[size]) });
  }
  return { delta, guides };
}
