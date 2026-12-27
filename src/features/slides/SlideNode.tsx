import { useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import { NodeResizer, type NodeProps } from '@xyflow/react';
import { BrandIcon } from '../mindmap/BrandIcons';
import { SlideContext } from './context';
import { DrawingContent, itemStyle, ShapeContent, TEXT_PADDING, TextContent, textBox, textStyle } from './elements';
import { VideoSlide } from './VideoSlide';
import type { SlideItem, SlideNode as SlideNodeType } from './types';

function EditableText({ id, data }: { id: string; data: SlideItem }) {
  const ctx = useContext(SlideContext);
  const editing = ctx.editing === id && !ctx.presenting;
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const opened = useRef(false);
  const ctxRef = useRef(ctx); ctxRef.current = ctx;
  useLayoutEffect(() => {
    const input = area.current;
    if (input) { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; }
    // Opening a presentation is not an edit: only grow after something changed.
    if (!opened.current) { opened.current = true; return; }
    const content = (input ?? box.current?.firstElementChild) as HTMLElement | null;
    if (!box.current || !content) return;
    const needed = content.offsetHeight + (data.padding ?? TEXT_PADDING) * 2;
    if (content.scrollHeight && needed > box.current.clientHeight + 1) ctxRef.current.grow(id, needed);
  }, [id, editing, data.text, data.fontSize, data.font, data.bold, data.list, data.lineHeight, data.padding]);
  return <div ref={box} className={editing ? 'slide-text nodrag nowheel' : 'slide-text'} style={textBox(data)}>
    {editing
      ? <textarea ref={area} autoFocus rows={1} aria-label="Texto do slide" className="slide-text-input" value={data.text || ''} style={textStyle(data)} onFocus={e => { if (e.target.value === 'Escreva sua ideia') e.target.select(); }} onChange={e => ctx.patch(id, e.target.value)} onBlur={() => ctx.edit(null)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') ctx.edit(null); }} />
      : <TextContent data={data} />}
  </div>;
}

export function SlideNode({ id, data, selected, width = 0, height = 0 }: NodeProps<SlideNodeType>) {
  const ctx = useContext(SlideContext);
  const image = useRef<HTMLImageElement>(null);
  const flat = ['image', 'drawing', 'shape', 'logo'].includes(data.kind) || !data.background || data.background === 'transparent' || data.radius !== undefined;
  const line = data.shape === 'line' || data.shape === 'arrow';
  const freeRatio = data.kind === 'text' || data.kind === 'shape' || data.fit === 'cover';
  useEffect(() => { if (data.kind !== 'image') return; const el = image.current; if (el?.complete && el.naturalWidth) ctx.mediaSize(id, data.src, el.naturalWidth, el.naturalHeight); }, [id, data.kind, data.src]); // eslint-disable-line react-hooks/exhaustive-deps -- cached files finish loading before React attaches onLoad
  if (data.placeholder && ctx.presenting) return null;
  return <>
    <NodeResizer isVisible={!!selected && !ctx.presenting && ctx.editing !== id && !data.locked} minWidth={data.kind === 'text' ? 60 : 12} minHeight={data.kind === 'text' ? 24 : line ? 8 : 4} keepAspectRatio={!freeRatio} onResizeStart={ctx.checkpoint} lineClassName="slide-resize-line" handleClassName="slide-resize-handle" />
    <div className={`slide-item slide-kind-${data.kind} ${flat ? 'slide-frameless' : ''} ${data.href && ctx.presenting ? 'slide-has-link' : ''}`} style={itemStyle(data)}
      onDoubleClick={e => {
        if (ctx.presenting || data.locked) return;
        if (data.kind === 'text') { e.stopPropagation(); ctx.checkpoint(); ctx.edit(id); }
        if (data.placeholder) { e.stopPropagation(); ctx.chooseImage(id); }
      }}>
      {data.kind === 'text' && <EditableText id={id} data={data} />}
      {data.kind === 'shape' && <ShapeContent data={data} width={width} height={height} />}
      {data.kind === 'logo' && <div className="slide-logo" role="img" aria-label={data.name || 'Logo'}><BrandIcon name={data.icon} width="100%" height="100%" /></div>}
      {data.kind === 'image' && (data.placeholder
        ? <div className="slide-placeholder"><button type="button" className="nodrag" onClick={() => ctx.chooseImage(id)}><ImagePlus aria-hidden="true" />Escolher imagem</button></div>
        : <img ref={image} draggable={false} src={data.src} alt={data.name || 'Imagem do slide'} style={{ objectFit: data.fit ?? 'contain', borderRadius: data.radius ?? 0 }} onLoad={e => ctx.mediaSize(id, data.src, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={e => { e.currentTarget.alt = 'Não foi possível carregar esta imagem'; }} />)}
      {data.kind === 'video' && <VideoSlide src={data.src} name={data.name} presenting={ctx.presenting} onDimensions={(w, h) => ctx.mediaSize(id, data.src, w, h)} />}
      {data.kind === 'drawing' && <DrawingContent data={data} />}
    </div>
  </>;
}
