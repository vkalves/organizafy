import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, MoreVertical, Plus, RectangleHorizontal, StickyNote, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LayoutMenu } from './LayoutMenu';
import type { LayoutId } from './layouts';
import { SlidePreview } from './SlidePreview';
import { pageBackground, themeOf } from './theme';
import { pageIdOf, type SlideNode, type SlidePage, type SlideSettings } from './types';

type Props = {
  pages: SlidePage[]; nodes: SlideNode[]; settings: SlideSettings; currentId: string; size: { width: number; height: number };
  onSelect: (id: string) => void; onAdd: (layout: LayoutId) => void; onDuplicate: (id: string) => void; onRemove: (id: string) => void; onMove: (id: string, to: number) => void; onConvert: () => void;
};
const DRAG_TYPE = 'application/x-organizafy-page';

export const Filmstrip = memo(function Filmstrip({ pages, nodes, settings, currentId, size, onSelect, onAdd, onDuplicate, onRemove, onMove, onConvert }: Props) {
  // Thumbnails may lag a frame behind the canvas; dragging must stay smooth.
  const settled = useDeferredValue(nodes);
  const byPage = useMemo(() => {
    const map = new Map<string, SlideNode[]>();
    for (const node of settled) { const id = pageIdOf(node); if (map.has(id)) map.get(id)!.push(node); else map.set(id, [node]); }
    return map;
  }, [settled]);
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.querySelector('[aria-current=true]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [currentId, pages.length]);
  const drop = () => {
    const from = pages.findIndex(p => p.id === dragged);
    if (dragged && target !== null) onMove(dragged, target > from ? target - 1 : target);
    setDragged(null); setTarget(null);
  };
  return <div className="slides-filmstrip">
    <ol ref={list} aria-label="Slides da apresentação" onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setTarget(null); }}>
      {pages.map((page, index) => {
        const label = page.free ? 'Painel livre' : `Slide ${index + 1}`;
        return <li key={page.id} className={`slides-thumb ${dragged === page.id ? 'is-dragged' : ''}`} data-drop={target === index ? 'before' : target === pages.length && index === pages.length - 1 ? 'after' : undefined}
          draggable onDragStart={e => { e.dataTransfer.setData(DRAG_TYPE, page.id); e.dataTransfer.effectAllowed = 'move'; setDragged(page.id); }} onDragEnd={() => { setDragged(null); setTarget(null); }}
          onDragOver={e => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const row = getComputedStyle(e.currentTarget.parentElement!).flexDirection === 'row'; setTarget(index + ((row ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2) ? 1 : 0)); }}
          onDrop={e => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); drop(); }}>
          <span className="slides-thumb-number" aria-hidden="true">{index + 1}</span>
          <button type="button" className="slides-thumb-view" aria-label={label} aria-current={page.id === currentId} onClick={() => onSelect(page.id)}
            onKeyDown={e => { const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0; if (!step || !pages[index + step]) return; e.preventDefault(); onSelect(pages[index + step].id); (e.currentTarget.closest('ol')?.querySelectorAll<HTMLElement>('.slides-thumb-view')[index + step])?.focus(); }}>
            <SlidePreview page={page} nodes={byPage.get(page.id) ?? []} background={pageBackground(page, settings)} className="slides-thumb-drawing" />
            {page.notes && <StickyNote className="slides-thumb-note" aria-label="Tem anotações" />}
          </button>
          <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-thumb-menu" aria-label={`Opções de ${label}`}><MoreVertical /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="slides-toolbar-dropdown z-[120]">
              {page.free ? <DropdownMenuItem onSelect={onConvert}><RectangleHorizontal />Transformar em slide</DropdownMenuItem> : <DropdownMenuItem onSelect={() => onDuplicate(page.id)}><Copy />Duplicar</DropdownMenuItem>}
              <DropdownMenuItem disabled={!index} onSelect={() => onMove(page.id, index - 1)}><ArrowUp />Mover para antes</DropdownMenuItem>
              <DropdownMenuItem disabled={index === pages.length - 1} onSelect={() => onMove(page.id, index + 1)}><ArrowDown />Mover para depois</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={pages.length < 2} onSelect={() => onRemove(page.id)}><Trash2 />Excluir</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </li>;
      })}
    </ol>
    <LayoutMenu size={size} theme={themeOf(settings.theme)} onPick={onAdd}><button type="button" className="slides-add-page" aria-label="Novo slide"><Plus /><span>Novo slide</span></button></LayoutMenu>
  </div>;
});
