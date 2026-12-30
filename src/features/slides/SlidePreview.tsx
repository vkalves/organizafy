import { memo, useEffect, useRef } from 'react';
import { Play } from 'lucide-react';
import { StaticContent } from './SlideContent';
import { openData } from './open';
import { boundsOf, boxOf, cameraFor, contentsOf, SCREEN, type Box } from './scenes';
import { textStyle } from './text';
import type { SlideData, SlideNode } from './types';

/** The picture that the player on the panel is showing, so that a thumbnail does not download the video again. */
function VideoFrame({ id }: { id: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const mine = (el: Element) => el.closest<HTMLElement>('.slides-stage .react-flow__node')?.dataset.id === id;
    const draw = (video: HTMLVideoElement) => {
      const at = canvas.current;
      if (!video.videoWidth || !at || video.readyState < 2) return;
      at.width = 320; at.height = Math.round(320 * video.videoHeight / video.videoWidth);
      at.getContext('2d')?.drawImage(video, 0, 0, at.width, at.height);
    };
    [...document.querySelectorAll('video')].filter(mine).forEach(draw);
    // The player may come later than the thumbnail. Its events do not bubble, but can be seen on the way down.
    const loaded = (e: Event) => { if (e.target instanceof HTMLVideoElement && mine(e.target)) draw(e.target); };
    document.addEventListener('loadeddata', loaded, true); document.addEventListener('seeked', loaded, true);
    return () => { document.removeEventListener('loadeddata', loaded, true); document.removeEventListener('seeked', loaded, true); };
  }, [id]);
  return <canvas ref={canvas} width={320} height={180} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
}

/** What a group of elements looks like, without players or a second canvas that can be edited. */
export function Picture({ nodes, view, live = false, className }: { nodes: SlideNode[]; view: Box; live?: boolean; className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}>
    {[...nodes].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0)).map(node => {
      const d = node.data, { x, y, width, height } = boxOf(node), mark = Math.min(width, height) / 3;
      return <foreignObject key={node.id} x={x} y={y} width={width} height={height} style={{ overflow: 'visible' }}>
        <div style={{ width: '100%', height: '100%', ...(d.kind === 'text' && !d.tight && { height: 'auto', minHeight: '100%' }), overflow: d.kind === 'drawing' || d.kind === 'text' ? 'visible' : 'hidden', color: d.color, background: d.kind === 'shape' ? undefined : d.background }}>
          {d.kind === 'image' && <img loading="lazy" draggable={false} src={d.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />}
          {d.kind === 'text' && <div className={`slide-text ${d.tight ? 'is-tight' : ''}`} style={textStyle(d)}>{d.text}</div>}
          {d.kind === 'video' && <div style={{ position: 'relative', display: 'grid', placeItems: 'center', height: '100%', background: '#18181b' }}>
            {live && <VideoFrame id={node.id} />}
            <span style={{ position: 'relative', display: 'grid', placeItems: 'center', width: mark, height: mark, borderRadius: '50%', background: '#000a', color: '#fff' }}><Play size={mark / 2} fill="currentColor" /></span>
          </div>}
          <StaticContent data={d} />
        </div>
      </foreignObject>;
    })}
  </svg>;
}

/** A scene as it fills the screen while presenting. */
export function ScenePicture({ nodes }: { nodes: SlideNode[] }) {
  const box = boundsOf(nodes.map(boxOf));
  if (!box) return null;
  const { x, y, zoom } = cameraFor(box, SCREEN), width = SCREEN.width / zoom, height = SCREEN.height / zoom;
  return <Picture live nodes={nodes} view={{ x: x - width / 2, y: y - height / 2, width, height }} />;
}

// A long line of scenes would be unreadable in a card, so only the first one is shown.
export const SlidePreview = memo(function SlidePreview({ data }: { data: SlideData }) {
  const nodes = contentsOf(openData(data)).find(list => list.length), box = nodes && boundsOf(nodes.map(boxOf));
  if (!box) return <span className="text-xs text-muted-foreground">Tela em branco</span>;
  const pad = Math.max(30, box.width * .08);
  return <Picture className="h-full w-full p-3" nodes={nodes} view={{ x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} />;
});
