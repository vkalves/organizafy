import { memo, useContext, useRef, type CSSProperties } from 'react';
import { NodeResizeControl, NodeResizer, ResizeControlVariant, useStore, type NodeProps } from '@xyflow/react';
import { SlideContext } from './context';
import { StaticContent } from './SlideContent';
import { SlideImage } from './SlideImage';
import { textStyle } from './text';
import { VideoSlide } from './VideoSlide';
import type { SlideNode as SlideNodeType } from './types';

export const SlideNode = memo(function SlideNode({ id, data, selected, width, height }: NodeProps<SlideNodeType>) {
  const ctx = useContext(SlideContext);
  const start = useRef({ width: 1, fontSize: 1 });
  const text = data.kind === 'text';
  const frameless = !text && data.kind !== 'video' && data.kind !== 'logo' || !data.background || data.background === 'transparent';
  const adjustable = selected && !ctx.presenting && ctx.editing !== id;
  const zoom = useStore(s => adjustable ? s.transform[2] : 1);
  // The frame and its handles look the same at any zoom. Around something small, they would leave no place to grab it.
  const unit = { '--unit': 1 / zoom } as CSSProperties, handle = Math.min(width ?? 0, height ?? 0) * zoom < 40 ? 'is-out' : '';
  const className = `slide-text ${data.tight ? 'is-tight' : ''}`;
  return <>
    <NodeResizer isVisible={adjustable} minWidth={12} minHeight={12} keepAspectRatio autoScale={false} lineStyle={unit} handleStyle={unit}
      onResizeStart={() => { ctx.checkpoint(); start.current = { width: width || 1, fontSize: data.fontSize }; }}
      onResize={(_, size) => { if (text) ctx.scaleText(id, size.width / start.current.width, start.current.fontSize); }}
      lineClassName="slide-frame" handleClassName={`slide-corner ${handle}`} />
    {text && adjustable && <NodeResizeControl position="right" variant={ResizeControlVariant.Handle} autoScale={false} style={unit} className={`slide-side ${handle}`} minWidth={60} onResizeStart={ctx.checkpoint} onResize={(_, size) => ctx.widenText(id, size.width)} />}
    <div className={`slide-item ${frameless ? 'slide-frameless' : ''} ${data.kind === 'drawing' ? 'slide-drawing' : ''} ${text && !data.tight ? 'is-note' : ''}`} style={{ background: data.kind === 'shape' ? undefined : data.background, color: data.color }} onDoubleClick={e => { if (text && !ctx.presenting) { e.stopPropagation(); ctx.checkpoint(); ctx.edit(id); } }}>
      {text && (ctx.editing === id && !ctx.presenting ?
        <textarea autoFocus aria-label="Texto do slide" rows={1} className={`nodrag nowheel ${className}`} value={data.text || ''} style={textStyle(data)} onFocus={e => e.target.select()} onChange={e => ctx.patch(id, e.target.value)} onBlur={() => ctx.edit(null)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') ctx.edit(null); }} /> :
        <div className={className} style={textStyle(data)}>{data.text}</div>)}
      {data.kind === 'image' && <SlideImage key={data.src} src={data.src} alt={data.name || 'Imagem do slide'} quiet={ctx.presenting} onSize={(w, h) => ctx.mediaSize(id, data.src, w, h)} />}
      {data.kind === 'video' && <VideoSlide key={data.src} src={data.src} name={data.name} presenting={ctx.presenting} muted={ctx.muted} onConvert={() => ctx.convert(id)} onDimensions={(w, h) => ctx.mediaSize(id, data.src, w, h)} />}
      <StaticContent data={data} />
    </div>
  </>;
});
