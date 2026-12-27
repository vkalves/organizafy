import { nodeSize, type SlideNode } from './types';

// Align individual centers while preserving each element's vertical position.
export function alignSlideNodesCenter(nodes: SlideNode[], targetX: number): SlideNode[] {
  return nodes.map(node => {
    const { width } = nodeSize(node);
    return {
      ...node,
      position: { ...node.position, x: targetX - width / 2 },
      data: node.data.kind === 'text' ? { ...node.data, align: 'center' } : node.data,
    };
  });
}

// Translate the entire composition on one axis. Never redistribute its elements.
export function centerSlideNodes(nodes: SlideNode[], direction: 'horizontal' | 'vertical', target: { x: number; y: number }) {
  if (!nodes.length) return { nodes, bounds: null };
  const sizes = nodes.map(nodeSize);
  const left = Math.min(...nodes.map(n => n.position.x));
  const top = Math.min(...nodes.map(n => n.position.y));
  const right = Math.max(...nodes.map((n, i) => n.position.x + sizes[i].width));
  const bottom = Math.max(...nodes.map((n, i) => n.position.y + sizes[i].height));
  const dx = direction === 'horizontal' ? target.x - (left + right) / 2 : 0;
  const dy = direction === 'vertical' ? target.y - (top + bottom) / 2 : 0;
  return {
    nodes: nodes.map(node => ({ ...node, position: { x: node.position.x + dx, y: node.position.y + dy } })),
    bounds: { x: left + dx, y: top + dy, width: right - left, height: bottom - top },
  };
}

// Organize only the selection when present; otherwise organize the whole canvas.
// Fixed gaps avoid overlap even when the original elements were stacked.
export function arrangeSlideNodes(nodes: SlideNode[], mode: 'row' | 'column' | 'grid'): SlideNode[] {
  const selection = nodes.filter(node => node.selected);
  const items = selection.length ? selection : nodes;
  if (items.length < 2) return nodes;
  const columns = mode === 'column' ? 1 : mode === 'row' ? items.length : Math.ceil(Math.sqrt(items.length));
  const widths = Array.from({ length: columns }, () => 0);
  const heights: number[] = [];
  items.forEach((node, i) => {
    const col = i % columns, row = Math.floor(i / columns);
    const size = nodeSize(node);
    widths[col] = Math.max(widths[col], size.width);
    heights[row] = Math.max(heights[row] || 0, size.height);
  });
  const left = Math.min(...items.map(n => n.position.x));
  const top = Math.min(...items.map(n => n.position.y));
  const positions = new Map(items.map((node, i) => [node.id, {
    x: left + widths.slice(0, i % columns).reduce((sum, width) => sum + width + 40, 0),
    y: top + heights.slice(0, Math.floor(i / columns)).reduce((sum, height) => sum + height + 40, 0),
  }]));
  return nodes.map(node => positions.has(node.id) ? { ...node, position: positions.get(node.id)! } : node);
}

export type Edge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
/** Line up elements with an edge or the center of a box (the slide or the selection). */
export function alignToBox(nodes: SlideNode[], ids: Set<string>, edge: Edge, box: { x: number; y: number; width: number; height: number }): SlideNode[] {
  return nodes.map(node => {
    if (!ids.has(node.id)) return node;
    const { width, height } = nodeSize(node);
    const position = { ...node.position };
    if (edge === 'left') position.x = box.x;
    if (edge === 'center') position.x = box.x + (box.width - width) / 2;
    if (edge === 'right') position.x = box.x + box.width - width;
    if (edge === 'top') position.y = box.y;
    if (edge === 'middle') position.y = box.y + (box.height - height) / 2;
    if (edge === 'bottom') position.y = box.y + box.height - height;
    return { ...node, position };
  });
}
/** Keep the outer elements in place and leave the same gap between the others. */
export function distributeNodes(nodes: SlideNode[], ids: Set<string>, axis: 'x' | 'y'): SlideNode[] {
  const size = axis === 'x' ? 'width' : 'height';
  const items = nodes.filter(n => ids.has(n.id)).sort((a, b) => a.position[axis] - b.position[axis]);
  if (items.length < 3) return nodes;
  const last = items[items.length - 1];
  const span = last.position[axis] + nodeSize(last)[size] - items[0].position[axis];
  const gap = (span - items.reduce((sum, n) => sum + nodeSize(n)[size], 0)) / (items.length - 1);
  let at = items[0].position[axis];
  const positions = new Map(items.map(n => { const start = at; at += nodeSize(n)[size] + gap; return [n.id, start]; }));
  return nodes.map(n => positions.has(n.id) ? { ...n, position: { ...n.position, [axis]: positions.get(n.id)! } } : n);
}
