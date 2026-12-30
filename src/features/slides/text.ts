import type { SlideItem } from './types';

export const textStyle = (data: SlideItem) => ({
  fontSize: data.fontSize, textAlign: data.align || 'left',
  fontWeight: data.tight ? (data.bold ? 800 : 500) : data.bold ? 700 : 400,
} as const);
/** Size of the text on screen, or null where there is no layout, such as in automated tests. */
export function measureText(data: SlideItem, width?: number) {
  const probe = document.createElement('div');
  probe.className = `slide-text ${data.tight ? 'is-tight' : ''}`;
  Object.assign(probe.style, { position: 'fixed', left: '-99999px', top: '0', height: 'auto', overflow: 'hidden', visibility: 'hidden', ...textStyle(data), fontSize: `${data.fontSize}px`, width: width ? `${width}px` : 'max-content', maxWidth: width ? 'none' : `${Math.max(1500, Math.min(1760, data.fontSize * 12))}px` });
  // A trailing line break also takes a line.
  probe.textContent = `${data.text || ' '}${data.text?.endsWith('\n') ? ' ' : ''}`;
  document.body.append(probe);
  const box = probe.getBoundingClientRect();
  probe.remove();
  return box.height ? { width: Math.ceil(box.width) + (width ? 0 : 2), height: Math.ceil(box.height) } : null;
}
