import { memo } from 'react';
import { StaticElement } from './elements';
import { boundsOf, byLayer, nodeSize, pageBox, type SlideNode, type SlidePage } from './types';

type Props = { page: SlidePage; nodes: SlideNode[]; background?: string; className?: string };

// A lightweight preview: never mount players or a second editable canvas.
function Preview({ page, nodes, background, className = 'h-full w-full' }: Props) {
  if (page.free && !boundsOf(nodes)) return <span className="text-xs text-muted-foreground">Tela em branco</span>;
  const box = pageBox(page, nodes);
  return <svg aria-hidden="true" className={className} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} style={{ background, display: 'block' }}>
    {byLayer(nodes).map(node => {
      const { width, height } = nodeSize(node);
      return <foreignObject key={node.id} x={node.position.x} y={node.position.y} width={width} height={height} style={{ overflow: 'visible' }}>
        <StaticElement data={node.data} width={width} height={height} />
      </foreignObject>;
    })}
  </svg>;
}
// Typing or dragging changes one slide; the other thumbnails keep their last drawing.
export const SlidePreview = memo(Preview, (a, b) => a.page === b.page && a.background === b.background && a.className === b.className
  && a.nodes.length === b.nodes.length && a.nodes.every((node, i) => {
    const other = b.nodes[i];
    return node === other || (node.data === other.data && node.position === other.position && node.width === other.width && node.height === other.height && node.style === other.style && node.zIndex === other.zIndex);
  }));
