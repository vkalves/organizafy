import type PptxGenJS from 'pptxgenjs';
import { BrandIcon } from '../../mindmap/BrandIcons';
import { DrawingContent, TEXT_PADDING } from '../elements';
import { pageBackground, themeOf } from '../theme';
import { byLayer, nodeSize, nodesOn, pageBox, pagesOf, safeMediaUrl, type FontKey, type SlideData, type SlideItem, type SlideNode } from '../types';
import { fileName, loadImage, mount, toDataUrl } from './shared';

// Fonts every PowerPoint has. The app's own fonts are not installed on other computers.
const OFFICE_FONTS: Record<FontKey, string> = { sans: 'Arial', display: 'Arial', serif: 'Georgia', mono: 'Courier New' };
const SHAPES = { rect: 'rect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', star: 'star5' } as const;
const PX = 96;

export function officeColor(value: string) {
  if (!value || value === 'transparent') return null;
  let hex = value.replace('#', '');
  if (hex.length < 6) hex = [...hex].map(c => c + c).join('');
  return { color: hex.slice(0, 6).toUpperCase(), alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1 };
}
const paint = (value: string, opacity = 1) => { const c = officeColor(value); return c && { color: c.color, transparency: Math.round(100 - c.alpha * opacity * 100) }; };

/** Draw at the size of the frame, cropping or fitting like the editor does. */
async function rasterize(src: string, width: number, height: number, fit: 'contain' | 'cover' = 'contain') {
  const image = await loadImage(src);
  const ratio = Math.min(3, Math.max(1, 1600 / Math.max(width, height)));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * ratio), height: Math.round(height * ratio) });
  const naturalWidth = image.naturalWidth || width, naturalHeight = image.naturalHeight || height;
  const scale = Math[fit === 'cover' ? 'max' : 'min'](canvas.width / naturalWidth, canvas.height / naturalHeight);
  canvas.getContext('2d')!.drawImage(image, (canvas.width - naturalWidth * scale) / 2, (canvas.height - naturalHeight * scale) / 2, naturalWidth * scale, naturalHeight * scale);
  return canvas.toDataURL('image/png');
}
async function vector(data: SlideItem, width: number, height: number) {
  const { host, unmount } = mount(<div style={{ color: data.color }}>{data.kind === 'logo' ? <BrandIcon name={data.icon} /> : <DrawingContent data={data} />}</div>);
  try {
    const svg = host.querySelector('svg')!;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height));
    svg.style.color = data.color;
    return await rasterize(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`, width, height);
  } finally { unmount(); }
}

async function addNode(slide: PptxGenJS.Slide, node: SlideNode, origin: { x: number; y: number }, k: number): Promise<boolean> {
  const d = node.data;
  if (d.placeholder) return true;
  const size = nodeSize(node);
  const box = { x: (node.position.x - origin.x) * k / PX, y: (node.position.y - origin.y) * k / PX, w: size.width * k / PX, h: size.height * k / PX };
  const rotate = ((d.rotation ?? 0) + 360) % 360;
  const link = d.href && safeMediaUrl(d.href);
  const hyperlink = link ? { url: link } : undefined;
  if (d.kind === 'text') {
    const fill = paint(d.background, d.opacity), color = paint(d.color, d.opacity);
    const lines = (d.text ?? '').split('\n');
    slide.addText(lines.map((text, i) => ({ text, options: { breakLine: i < lines.length - 1, ...(d.list && text.trim() && { bullet: d.list === 'number' ? { type: 'number' as const } : true }), ...(hyperlink && text && { hyperlink }) } })), {
      ...box, rotate, margin: (d.padding ?? TEXT_PADDING) * k * .75, fontFace: OFFICE_FONTS[d.font ?? 'sans'], fontSize: Math.round(d.fontSize * k * .75 * 10) / 10,
      bold: !!d.bold, italic: !!d.italic, ...(d.underline && { underline: { style: 'sng' as const } }), color: color?.color, transparency: color?.transparency,
      align: d.align ?? 'left', valign: d.valign ?? 'top', lineSpacingMultiple: Math.round((d.lineHeight ?? 1.3) * .84 * 100) / 100, wrap: true, fit: 'shrink',
      ...(fill && { fill }), ...(d.radius && fill && { shape: 'roundRect' as PptxGenJS.ShapeType, rectRadius: Math.min(d.radius * k / PX, box.w / 2, box.h / 2) }),
    });
    return true;
  }
  if (d.kind === 'shape') {
    const width = (d.strokeWidth ?? 0) * k * .75;
    const stroke = paint(d.color, d.opacity);
    if (d.shape === 'line' || d.shape === 'arrow') {
      slide.addShape('line' as PptxGenJS.ShapeType, { ...box, y: box.y + box.h / 2, h: 0, rotate, line: { ...stroke, width: Math.max(1, width || 3 * k), ...(d.shape === 'arrow' && { endArrowType: 'triangle' }) }, hyperlink });
      return true;
    }
    const fill = paint(d.background, d.opacity);
    const rounded = (d.shape ?? 'rect') === 'rect' && !!d.radius;
    slide.addShape((rounded ? 'roundRect' : SHAPES[d.shape ?? 'rect']) as PptxGenJS.ShapeType, {
      ...box, rotate, ...(fill && { fill }), ...(width && stroke && { line: { ...stroke, width } }), hyperlink,
      ...(rounded && { rectRadius: Math.min(d.radius! * k / PX, box.w / 2, box.h / 2) }),
    });
    return true;
  }
  if (d.kind === 'video') {
    const url = d.src && safeMediaUrl(d.src);
    slide.addText('▶  Assistir ao vídeo', { ...box, rotate, align: 'center', valign: 'middle', color: 'FFFFFF', fontFace: 'Arial', fontSize: 16, fill: { color: '18181B' }, ...(url && { hyperlink: { url } }) });
    return true;
  }
  try {
    const data = d.kind === 'image' ? await rasterize(await toDataUrl(d.src!), size.width, size.height, d.fit) : await vector(d, size.width, size.height);
    slide.addImage({ data, ...box, rotate, transparency: Math.round(100 - (d.opacity ?? 1) * 100), altText: d.name ?? '', hyperlink });
    return true;
  } catch { return false; }
}

export async function buildPptx(title: string, data: SlideData) {
  const { default: Pptx } = await import('pptxgenjs');
  const pptx = new Pptx();
  const pages = pagesOf(data).map((page, index) => ({ page, index, nodes: nodesOn(data.nodes, page.id) })).filter(({ page, nodes }, _, all) => !page.free || nodes.length || all.length === 1);
  const first = pageBox(pages[0].page, pages[0].nodes);
  // PowerPoint has one size per file. Extra-large panels are scaled to a common sheet.
  const sheet = 1280 / Math.max(first.width, first.height);
  const layout = { width: first.width * sheet, height: first.height * sheet };
  pptx.defineLayout({ name: 'ORGANIZAFY', width: layout.width / PX, height: layout.height / PX });
  pptx.layout = 'ORGANIZAFY';
  pptx.title = title;
  let missing = 0;
  for (const { page, index, nodes } of pages) {
    const slide = pptx.addSlide();
    const background = officeColor(pageBackground(page, data));
    if (background) slide.background = { color: background.color };
    const box = pageBox(page, nodes);
    const k = Math.min(layout.width / box.width, layout.height / box.height);
    const origin = { x: box.x - (layout.width / k - box.width) / 2, y: box.y - (layout.height / k - box.height) / 2 };
    for (const node of byLayer(nodes)) if (!await addNode(slide, node, origin, k)) missing++;
    if (data.showNumbers && !page.free) slide.addText(String(index + 1), { x: layout.width / PX - .9, y: layout.height / PX - .45, w: .6, h: .3, align: 'right', fontSize: 11, fontFace: 'Arial', color: officeColor(themeOf(data.theme).muted)!.color });
    if (page.notes) slide.addNotes(page.notes);
  }
  return { pptx, missing };
}
export async function exportPptx(title: string, data: SlideData) {
  const { pptx, missing } = await buildPptx(title, data);
  await pptx.writeFile({ fileName: `${fileName(title)}.pptx` });
  return missing;
}
