import { BrandIcon } from '../mindmap/BrandIcons';
import type { MindIconName } from '../mindmap/BrandIcons';
import { isPlainLogo, logoUrl } from './logos';
import { emojiUrl, EMOJIS } from './emojis';
import type { SlideItem } from './types';

/** What an element looks like when it does not depend on the editor: used on the panel and in previews. */
export function StaticContent({ data }: { data: SlideItem }) {
  if (data.kind === 'logo' && !isPlainLogo(data.icon)) return <img className="slide-emoji" draggable={false} src={logoUrl(data.icon)} alt={data.name || 'Logo'} />;
  if (data.kind === 'logo') return <div className="slide-logo" role="img" aria-label={data.name || 'Logo'}><BrandIcon name={data.icon as MindIconName} width="100%" height="100%" /></div>;
  if (data.kind === 'emoji') return <img className="slide-emoji" draggable={false} src={emojiUrl(data.emoji)} alt={EMOJIS.find(e => e.id === data.emoji)?.char ?? 'Emoji'} />;
  // Only the lines can be clicked, with some room around them, so that a circle does not get in the way of what is in it.
  if (data.kind === 'drawing') return <svg width="100%" height="100%" viewBox={`0 0 ${data.viewWidth} ${data.viewHeight}`} preserveAspectRatio="none" fill="none" strokeLinecap="round" strokeLinejoin="round"><path className="slide-reach" d={data.path} stroke="transparent" strokeWidth={(data.strokeWidth ?? 16) + 40} /><path d={data.path} stroke={data.color} strokeWidth={data.strokeWidth} /></svg>;
  if (data.kind === 'shape') return <div style={{ width: '100%', height: '100%', background: data.background, borderRadius: data.shape === 'ellipse' ? '50%' : data.radius }} />;
  return null;
}
