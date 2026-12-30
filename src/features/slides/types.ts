import type { Node, Viewport } from '@xyflow/react';

export type SlideItem = {
  kind: 'text' | 'image' | 'video' | 'drawing' | 'logo' | 'emoji' | 'shape';
  icon?: string;
  emoji?: string;
  text?: string;
  src?: string;
  storagePath?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  name?: string;
  color: string;
  background: string;
  fontSize: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  path?: string;
  strokeWidth?: number;
  viewWidth?: number;
  viewHeight?: number;
  /** Big, close letters without a box around them. */
  tight?: boolean;
  /** The width follows the text until someone chooses one. */
  autoWidth?: boolean;
  shape?: string;
  radius?: number;
};
export type SlideNode = Node<SlideItem, 'slide'>;
/** `scale` is how many times bigger than a Full HD screen a scene had to be to hold what is in it. */
export type SceneItem = { id: string; scale?: number };
/** `scenes` are in the order they are shown, and `last` is the one that was being edited. Older presentations have neither. */
export type SlideData = { kind: 'slides'; version: 1; background?: string; showGrid?: boolean; nodes: SlideNode[]; scenes?: SceneItem[]; last?: string; viewport: Viewport };
export type SlideRow = { id: string; title: string; data: SlideData; updated_at: string };
export const emptySlides = (): SlideData => ({ kind: 'slides', version: 1, background: '#000000', showGrid: false, nodes: [], viewport: { x: 80, y: 80, zoom: 1 } });
export function isSlideData(data: unknown): data is SlideData {
  return !!data && typeof data === 'object' && 'kind' in data && data.kind === 'slides';
}
export function cleanNodes(nodes: SlideNode[]): SlideNode[] {
  return nodes.map(({ id, type, position, data, style, width, height, zIndex }) => ({ id, type, position, data, style, width, height, zIndex }));
}
export function safeMediaUrl(value: string) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
export type Point = { x: number; y: number };
/** A hand-drawn line without corners: each point only guides the curve between its neighbours. */
export function smoothPath(points: Point[], origin: Point = { x: 0, y: 0 }) {
  const at = (p: Point) => `${+(p.x - origin.x).toFixed(1)},${+(p.y - origin.y).toFixed(1)}`;
  const kept = points.filter((p, i) => !i || i === points.length - 1 || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > .5);
  if (kept.length === 1) return `M${at(kept[0])} l0.01,0`;
  if (kept.length === 2) return `M${at(kept[0])} L${at(kept[1])}`;
  const curves = kept.slice(1, -1).map((p, i) => `Q${at(p)} ${at(i === kept.length - 3 ? kept[i + 2] : { x: (p.x + kept[i + 2].x) / 2, y: (p.y + kept[i + 2].y) / 2 })}`);
  return `M${at(kept[0])} ${curves.join(' ')}`;
}
/** One element for one stroke or for several that belong together. */
export function drawingNode(input: Point[] | Point[][], color: string, strokeWidth: number): SlideNode {
  const strokes = (Array.isArray(input[0]) ? input : [input]) as Point[][], points = strokes.flat();
  const pad = strokeWidth + 2;
  const minX = Math.min(...points.map(p => p.x)) - pad;
  const minY = Math.min(...points.map(p => p.y)) - pad;
  const w = Math.max(1, Math.max(...points.map(p => p.x)) - minX + pad);
  const h = Math.max(1, Math.max(...points.map(p => p.y)) - minY + pad);
  const path = strokes.map(stroke => smoothPath(stroke, { x: minX, y: minY })).join(' ');
  return { id: crypto.randomUUID(), type: 'slide', position: { x: minX, y: minY }, width: w, height: h, style: { width: w, height: h }, data: { kind: 'drawing', color, background: 'transparent', fontSize: 24, path, strokeWidth, viewWidth: w, viewHeight: h } };
}

// Fit the frame to the actual media, without changing the file or enlarging its pixels.
// Run once per file so reopening it does not undo the user's manual resizing.
export function fitMediaNode(node: SlideNode, width: number, height: number): SlideNode {
  if (!['image', 'video'].includes(node.data.kind) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return node;
  if (node.data.naturalWidth === width && node.data.naturalHeight === height) return node;
  const boxWidth = Number(node.style?.width) || node.width || 480;
  const boxHeight = Number(node.style?.height) || node.height || 300;
  const scale = Math.min(1, boxWidth / width, boxHeight / height);
  const nextWidth = width * scale;
  const nextHeight = height * scale;
  return {
    ...node,
    position: { x: node.position.x + (boxWidth - nextWidth) / 2, y: node.position.y + (boxHeight - nextHeight) / 2 },
    width: nextWidth, height: nextHeight,
    style: { ...node.style, width: nextWidth, height: nextHeight },
    data: { ...node.data, naturalWidth: width, naturalHeight: height },
  };
}
