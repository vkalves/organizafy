import { Video } from 'lucide-react';
import { StaticContent } from './SlideContent';
import { SlideImage } from './SlideImage';
import { boundsOf, boxOf, findGroups } from './groups';
import { textStyle } from './text';
import type { SlideNode } from './types';

// A lightweight preview: never mount players or a second editable canvas. A long line of things
// would be unreadable in a card, so only the beginning is shown.
export function SlidePreview({ nodes: all }: { nodes: SlideNode[] }) {
  const [first] = findGroups(all);
  if (!first) return <span className="text-xs text-muted-foreground">Tela em branco</span>;
  const nodes = all.filter(node => first.ids.has(node.id));
  const box = boundsOf(nodes.map(boxOf))!;
  const pad = Math.max(30, box.width * .08);
  return <svg aria-hidden="true" className="h-full w-full p-3" viewBox={`${box.x - pad} ${box.y - pad} ${box.width + pad * 2} ${box.height + pad * 2}`}>
    {nodes.sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0)).map(node => {
      const d = node.data, { x, y, width, height } = boxOf(node);
      return <foreignObject key={node.id} x={x} y={y} width={width} height={height} style={{ overflow: 'visible' }}>
        <div style={{ width: '100%', height: '100%', ...(d.kind === 'text' && !d.tight && { height: 'auto', minHeight: '100%' }), overflow: d.kind === 'drawing' || d.kind === 'text' ? 'visible' : 'hidden', color: d.color, background: d.kind === 'shape' ? undefined : d.background }}>
          {d.kind === 'image' && <SlideImage quiet lazy src={d.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />}
          {d.kind === 'text' && <div className={`slide-text ${d.tight ? 'is-tight' : ''}`} style={textStyle(d)}>{d.text}</div>}
          {d.kind === 'video' && <div style={{ display: 'grid', placeItems: 'center', height: '100%', background: '#18181b' }}><Video size={Math.min(width, height) / 3} /></div>}
          <StaticContent data={d} />
        </div>
      </foreignObject>;
    })}
  </svg>;
}
