import type { MindIconName } from '../mindmap/BrandIcons';
import type { Node, Viewport } from '@xyflow/react';

export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'line' | 'arrow';
export type FontKey = 'sans' | 'display' | 'serif' | 'mono';
/** Colors that follow the presentation theme. Choosing a custom color clears the role. */
export type ColorRole = 'title' | 'text' | 'muted' | 'accent' | 'surface';
export type SlideTransition = 'fade' | 'slide' | 'none';

export type SlideItem = {
  kind: 'text' | 'image' | 'video' | 'drawing' | 'logo' | 'shape';
  /** Slide that owns the element. Missing on elements of the original free panel. */
  page?: string;
  icon?: MindIconName;
  text?: string;
  src?: string;
  storagePath?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  name?: string;
  color: string;
  background: string;
  colorRole?: ColorRole;
  backgroundRole?: ColorRole;
  fontSize: number;
  font?: FontKey;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  list?: 'bullet' | 'number';
  lineHeight?: number;
  padding?: number;
  shape?: ShapeKind;
  radius?: number;
  opacity?: number;
  rotation?: number;
  /** `cover` fills the whole frame, `contain` shows the complete picture. */
  fit?: 'contain' | 'cover';
  /** An image frame waiting for a file. Never shown while presenting or exporting. */
  placeholder?: boolean;
  href?: string;
  locked?: boolean;
  path?: string;
  strokeWidth?: number;
  viewWidth?: number;
  viewHeight?: number;
};
export type SlideNode = Node<SlideItem, 'slide'>;
export type SlidePage = {
  id: string;
  name?: string;
  /** The original endless panel. Regular slides have fixed edges. */
  free?: boolean;
  width: number;
  height: number;
  background?: string;
  notes?: string;
};
export type SlideSettings = { background?: string; showGrid?: boolean; theme?: string; transition?: SlideTransition; showNumbers?: boolean };
export type SlideData = SlideSettings & { kind: 'slides'; version: 1; pages?: SlidePage[]; nodes: SlideNode[]; viewport: Viewport };
export type SlideRow = { id: string; title: string; data: SlideData; updated_at: string };

export const BOARD_ID = 'board';
export const boardPage = (): SlidePage => ({ id: BOARD_ID, free: true, width: 1280, height: 720 });

/** A blank free panel, the format every presentation had before slides existed. */
export const emptySlides = (): SlideData => ({ kind: 'slides', version: 1, nodes: [], viewport: { x: 80, y: 80, zoom: 1 } });
export function isSlideData(data: unknown): data is SlideData {
  return !!data && typeof data === 'object' && 'kind' in data && data.kind === 'slides';
}

/** Presentations saved before slides existed are read as a single free panel. */
export function pagesOf(data: Pick<SlideData, 'pages'>): SlidePage[] {
  return data.pages?.length ? data.pages : [boardPage()];
}
export const pageIdOf = (node: SlideNode) => node.data.page ?? BOARD_ID;
export const nodesOn = (nodes: SlideNode[], pageId: string) => nodes.filter(node => pageIdOf(node) === pageId);
/** An untouched free panel needs no page list, so older records are not rewritten. */
export const onlyBoard = (pages: SlidePage[]) => pages.length === 1 && pages[0].id === BOARD_ID && !pages[0].notes && !pages[0].name;

/** Resizing updates `width`/`height`; `style` may still hold the size from creation. */
export function nodeSize(node: SlideNode) {
  return {
    width: node.width || Number(node.style?.width) || node.measured?.width || 420,
    height: node.height || Number(node.style?.height) || node.measured?.height || 260,
  };
}
export function boundsOf(nodes: SlideNode[]) {
  if (!nodes.length) return null;
  const boxes = nodes.map(node => ({ ...node.position, ...nodeSize(node) }));
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}
/** Visible area of a page: its fixed edges, or the framed content of a free panel. */
export function pageBox(page: SlidePage, nodes: SlideNode[]) {
  const bounds = page.free ? boundsOf(nodes) : null;
  if (!bounds) return { x: 0, y: 0, width: page.width, height: page.height };
  const scale = Math.max(1, (bounds.width + 80) / page.width, (bounds.height + 80) / page.height);
  const width = page.width * scale, height = page.height * scale;
  return { x: bounds.x + bounds.width / 2 - width / 2, y: bounds.y + bounds.height / 2 - height / 2, width, height };
}
export const byLayer = (nodes: SlideNode[]) => [...nodes].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

export function cleanNodes(nodes: SlideNode[]): SlideNode[] {
  return nodes.map(({ id, type, position, data, style, width, height, zIndex }) => ({
    id, type, position, data,
    style: width && height ? { ...style, width, height } : style,
    width, height, zIndex,
  }));
}
export function safeMediaUrl(value: string) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
export function drawingNode(points: { x: number; y: number }[], color: string, strokeWidth: number): SlideNode {
  const pad = strokeWidth + 2;
  const minX = Math.min(...points.map(p => p.x)) - pad;
  const minY = Math.min(...points.map(p => p.y)) - pad;
  const w = Math.max(1, Math.max(...points.map(p => p.x)) - minX + pad);
  const h = Math.max(1, Math.max(...points.map(p => p.y)) - minY + pad);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${p.x - minX},${p.y - minY}`).join(' ') + (points.length === 1 ? ' l0.01,0' : '');
  return { id: crypto.randomUUID(), type: 'slide', position: { x: minX, y: minY }, style: { width: w, height: h }, data: { kind: 'drawing', color, background: 'transparent', fontSize: 24, path, strokeWidth, viewWidth: w, viewHeight: h } };
}

// Fit the frame to the actual media, without changing the file or enlarging its pixels.
// Run once per file so reopening it does not undo the user's manual resizing.
export function fitMediaNode(node: SlideNode, width: number, height: number): SlideNode {
  if (!['image', 'video'].includes(node.data.kind) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return node;
  if (node.data.naturalWidth === width && node.data.naturalHeight === height) return node;
  // A filled frame keeps the size chosen in the layout.
  if (node.data.fit === 'cover') return { ...node, data: { ...node.data, naturalWidth: width, naturalHeight: height } };
  const { width: boxWidth, height: boxHeight } = nodeSize(node);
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
