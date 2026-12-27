import type { CSSProperties } from 'react';
import { Image as ImageIcon, Video } from 'lucide-react';
import { BrandIcon } from '../mindmap/BrandIcons';
import { FONTS } from './theme';
import { byLayer, nodeSize, pageBox, type SlideItem, type SlideNode, type SlidePage } from './types';

// One drawing for the editor, thumbnails, PDF and PNG. Styles are inline on purpose:
// exported slides are rendered outside of the app's stylesheet.
export const TEXT_PADDING = 24;
export function textStyle(d: SlideItem): CSSProperties {
  return {
    margin: 0, fontFamily: FONTS[d.font ?? 'sans'].css, fontSize: d.fontSize, fontWeight: d.bold ? 700 : 400, fontStyle: d.italic ? 'italic' : 'normal',
    textDecoration: d.underline ? 'underline' : 'none', textAlign: d.align || 'left', lineHeight: d.lineHeight ?? 1.3, letterSpacing: d.font === 'display' ? '-0.02em' : 'normal',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
  };
}
export const textBox = (d: SlideItem): CSSProperties => ({
  boxSizing: 'border-box', width: '100%', height: '100%', padding: d.padding ?? TEXT_PADDING, display: 'flex', flexDirection: 'column',
  justifyContent: d.valign === 'middle' ? 'center' : d.valign === 'bottom' ? 'flex-end' : 'flex-start',
});
export function itemStyle(d: SlideItem): CSSProperties {
  return {
    background: d.kind === 'shape' || (d.kind === 'image' && !d.placeholder) ? 'transparent' : d.background, color: d.color,
    ...(d.radius !== undefined && { borderRadius: d.radius }),
    ...(d.opacity !== undefined && { opacity: d.opacity }),
    ...(d.rotation && { transform: `rotate(${d.rotation}deg)` }),
  };
}
export function TextContent({ data }: { data: SlideItem }) {
  if (!data.list) return <div style={textStyle(data)}>{data.text}</div>;
  let number = 0;
  return <div style={textStyle(data)}>{(data.text || '').split('\n').map((line, i) => line.trim()
    ? <div key={i} style={{ display: 'flex', gap: '.5em', justifyContent: data.align === 'center' ? 'center' : data.align === 'right' ? 'flex-end' : 'flex-start' }}><span style={{ flexShrink: 0, minWidth: '.7em', opacity: .65 }}>{data.list === 'number' ? `${++number}.` : '•'}</span><span style={{ minWidth: 0 }}>{line}</span></div>
    : <div key={i}>&nbsp;</div>)}</div>;
}
const star = Array.from({ length: 10 }, (_, i) => {
  const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .2 : .5;
  return [.5 + r * Math.cos(angle), .5 + r * Math.sin(angle)];
});
export function ShapeContent({ data, width, height }: { data: SlideItem; width: number; height: number }) {
  const stroke = data.strokeWidth ?? 0;
  const w = Math.max(1, width), h = Math.max(1, height), inset = stroke / 2;
  const paint = { fill: data.background, stroke: stroke ? data.color : 'none', strokeWidth: stroke, strokeLinejoin: 'round' as const };
  const polygon = (points: number[][]) => <polygon {...paint} points={points.map(([x, y]) => `${inset + x * (w - stroke)},${inset + y * (h - stroke)}`).join(' ')} />;
  const line = Math.max(1, stroke || 4), head = Math.max(12, line * 3.4);
  return <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
    {(!data.shape || data.shape === 'rect') && <rect {...paint} x={inset} y={inset} width={Math.max(0, w - stroke)} height={Math.max(0, h - stroke)} rx={Math.min(data.radius ?? 0, w / 2, h / 2)} />}
    {data.shape === 'ellipse' && <ellipse {...paint} cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - inset)} ry={Math.max(0, h / 2 - inset)} />}
    {data.shape === 'triangle' && polygon([[.5, 0], [1, 1], [0, 1]])}
    {data.shape === 'diamond' && polygon([[.5, 0], [1, .5], [.5, 1], [0, .5]])}
    {data.shape === 'star' && polygon(star)}
    {data.shape === 'line' && <line x1={inset} x2={w - inset} y1={h / 2} y2={h / 2} stroke={data.color} strokeWidth={line} strokeLinecap="round" />}
    {data.shape === 'arrow' && <><line x1={inset} x2={w - head * .8} y1={h / 2} y2={h / 2} stroke={data.color} strokeWidth={line} strokeLinecap="round" /><polygon fill={data.color} points={`${w - head},${h / 2 - head / 2} ${w},${h / 2} ${w - head},${h / 2 + head / 2}`} /></>}
  </svg>;
}
export const DrawingContent = ({ data }: { data: SlideItem }) => <svg width="100%" height="100%" viewBox={`0 0 ${data.viewWidth} ${data.viewHeight}`} preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }}><path d={data.path} fill="none" stroke={data.color} strokeWidth={data.strokeWidth} strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Non-interactive element. `output` hides frames that are still waiting for an image. */
export function StaticElement({ data: d, width, height, output = false }: { data: SlideItem; width: number; height: number; output?: boolean }) {
  if (d.placeholder && output) return null;
  return <div style={{ boxSizing: 'border-box', width: '100%', height: '100%', overflow: d.kind === 'image' || d.kind === 'video' ? 'hidden' : 'visible', ...itemStyle(d) }}>
    {d.kind === 'text' && <div style={textBox(d)}><TextContent data={d} /></div>}
    {d.kind === 'shape' && <ShapeContent data={d} width={width} height={height} />}
    {d.kind === 'logo' && <BrandIcon name={d.icon} width="100%" height="100%" style={{ display: 'block' }} />}
    {d.kind === 'image' && (d.placeholder ? <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><ImageIcon size={Math.min(width, height) / 5} style={{ opacity: .6 }} /></div>
      : <img src={d.src} alt="" loading={output ? 'eager' : 'lazy'} style={{ display: 'block', width: '100%', height: '100%', objectFit: d.fit ?? 'contain' }} />)}
    {d.kind === 'video' && <div style={{ display: 'grid', placeItems: 'center', height: '100%', background: '#18181b', color: '#e4e4e7', borderRadius: d.radius ?? 16 }}><Video size={Math.min(width, height) / 3} /></div>}
    {d.kind === 'drawing' && <DrawingContent data={d} />}
  </div>;
}

/** A complete slide at its real size, for PDF and PNG. */
export function StaticPage({ page, nodes, background, number }: { page: SlidePage; nodes: SlideNode[]; background: string; number?: { value: number; color: string } }) {
  const box = pageBox(page, nodes);
  return <div style={{ position: 'relative', width: box.width, height: box.height, overflow: 'hidden', background }}>
    {byLayer(nodes).map(node => {
      const { width, height } = nodeSize(node);
      return <div key={node.id} style={{ position: 'absolute', left: node.position.x - box.x, top: node.position.y - box.y, width, height }}><StaticElement data={node.data} width={width} height={height} output /></div>;
    })}
    {number && <SlideNumber {...number} height={box.height} />}
  </div>;
}
export const SlideNumber = ({ value, color, height }: { value: number; color: string; height: number }) =>
  <span style={{ position: 'absolute', right: '2.6%', bottom: '2.6%', color, fontFamily: FONTS.sans.css, fontSize: Math.max(12, Math.min(height * .026, 34)), lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{value}</span>;
