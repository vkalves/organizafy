import { memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore, ViewportPortal } from '@xyflow/react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, GalleryHorizontal, Merge, MoreHorizontal, MoveLeft, MoveRight, Plus, Scan, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { isLinedUp, sceneTitle, type Box, type Scene } from './scenes';
import { ScenePicture } from './SlidePreview';
import { IconButton } from './SlideTools';
import type { SlideNode } from './types';

const HIDDEN = 'organizafyd:slides:cenas-escondidas';
type Actions = {
  go: (index: number) => void; add: (after?: number) => void; reorder: (from: number, to: number) => void;
  duplicate: (index: number) => void; join: (index: number) => void; remove: (index: number) => void;
  tidy: () => void; seeAll: () => void; move: (by: 1 | -1) => void;
};
type Props = { nodes: SlideNode[]; scenes: Scene[]; current: number; blankAt: number | null; overview: boolean; actions: Actions };

const same = (a: { nodes: SlideNode[]; box: Box }, b: { nodes: SlideNode[]; box: Box }) => a.nodes.length === b.nodes.length
  && (['x', 'y', 'width', 'height'] as const).every(k => a.box[k] === b.box[k])
  && a.nodes.every((n, i) => { const o = b.nodes[i]; return n.id === o.id && n.data === o.data && n.position.x === o.position.x && n.position.y === o.position.y && n.width === o.width && n.height === o.height && n.zIndex === o.zIndex; });
/** Drawn again only when something in the scene changes. */
const Thumbnail = memo(ScenePicture, same);

/** The scenes in order, as the audience will see them: click to go to one, drag to change the order. */
export function SceneStrip({ nodes, scenes, current, blankAt, overview, actions }: Props) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDDEN) === '1'; } catch { return false; } });
  const [menu, setMenu] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; by: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const press = useRef<{ from: number; x: number; y: number; scroll: number; id: number; timer: number; on: boolean; at: number } | null>(null);
  const dragged = useRef(false);
  const toggle = () => setHidden(v => { try { localStorage.setItem(HIDDEN, v ? '0' : '1'); } catch { /* Only a preference. */ } return !v; });

  const shown = blankAt ?? current;
  useEffect(() => {
    const at = list.current, tile = at?.children[shown] as HTMLElement | undefined;
    if (!at || !tile || press.current?.on) return;
    const left = tile.offsetLeft, right = left + tile.offsetWidth, room = 40;
    const to = left - room < at.scrollLeft ? left - room : right + room > at.scrollLeft + at.clientWidth ? right + room - at.clientWidth : null;
    if (to !== null) at.scrollTo?.({ left: to, behavior: 'smooth' });
  }, [shown, scenes.length, hidden, blankAt]);

  // --- Dragging a scene to another place. A finger has to hold it first, as sliding scrolls the list.
  const tiles = () => [...(list.current?.querySelectorAll<HTMLElement>('[data-scene]') ?? [])];
  const begin = () => { const p = press.current; if (!p || p.on) return; p.on = true; dragged.current = true; setMenu(null); try { list.current?.setPointerCapture(p.id); } catch { /* The finger is already gone. */ } follow(); };
  const follow = () => {
    const p = press.current, at = list.current;
    if (!p?.on || !at) return;
    const middles = tiles().map((t, i) => i === p.from ? null : t.offsetLeft + t.offsetWidth / 2), x = p.at - at.getBoundingClientRect().left + at.scrollLeft;
    setDrag({ from: p.from, to: middles.filter(m => m !== null && m < x).length, by: p.at - p.x + at.scrollLeft - p.scroll });
  };
  const end = (commit: boolean) => {
    const p = press.current; press.current = null;
    if (!p) return;
    clearTimeout(p.timer); setDrag(null);
    if (p.on) { setTimeout(() => { dragged.current = false; }); if (commit && drag && drag.to !== p.from) actions.reorder(p.from, drag.to); }
  };
  const down = (e: ReactPointerEvent, from: number) => {
    if (e.button !== 0 || !e.isPrimary || scenes.length < 2) return;
    press.current = { from, x: e.clientX, y: e.clientY, scroll: list.current?.scrollLeft ?? 0, id: e.pointerId, at: e.clientX, on: false, timer: e.pointerType === 'mouse' ? 0 : window.setTimeout(begin, 280) };
  };
  const moving = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p) return;
    p.at = e.clientX;
    if (!p.on) { const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6; if (!far) return; if (e.pointerType === 'mouse') begin(); else { clearTimeout(p.timer); press.current = null; } return; }
    follow();
  };
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const at = list.current, stop = (e: TouchEvent) => e.preventDefault(), cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
    // Close to the ends, the list goes on by itself.
    const timer = window.setInterval(() => { const p = press.current; if (!p?.on || !at) return; const { left, right } = at.getBoundingClientRect(), by = p.at < left + 40 ? -12 : p.at > right - 40 ? 12 : 0; if (by) { at.scrollLeft += by; follow(); } }, 16);
    at?.addEventListener('touchmove', stop, { passive: false }); window.addEventListener('keydown', cancel, true);
    return () => { clearInterval(timer); at?.removeEventListener('touchmove', stop); window.removeEventListener('keydown', cancel, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  const byScene = scenes.map(s => nodes.filter(n => s.ids.has(n.id)));
  const tile = (scene: Scene, i: number) => {
    const own = drag?.from === i, aside = drag && !own ? (i > drag.from && i <= drag.to ? -1 : i < drag.from && i >= drag.to ? 1 : 0) : 0, title = sceneTitle(byScene[i]);
    return <li key={[...scene.ids][0]} data-scene={i} className={`scene-tile ${i === current && blankAt === null ? 'is-current' : ''} ${own ? 'is-dragged' : ''}`} style={{ '--aside': aside, ...(own && { transform: `translateX(${drag.by}px)` }) } as CSSProperties}
      onContextMenu={e => { e.preventDefault(); if (!press.current?.on) { end(false); setMenu(i); } }}>
      <button type="button" className="scene-open" aria-label={`Cena ${i + 1}${title ? `: ${title}` : ''}`} title={title} aria-current={i === current && blankAt === null ? 'true' : undefined} onPointerDown={e => down(e, i)} onClick={() => { if (!dragged.current) actions.go(i); }}>
        <Thumbnail nodes={byScene[i]} box={scene.box} />
      </button>
      <span className="scene-number" aria-hidden="true">{i + 1}</span>
      <DropdownMenu modal={false} open={menu === i} onOpenChange={open => setMenu(open ? i : null)}>
        <DropdownMenuTrigger asChild><button type="button" className="scene-more" title="Opções da cena" aria-label={`Opções da cena ${i + 1}`}><MoreHorizontal /></button></DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" sideOffset={8} className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
          <DropdownMenuItem disabled={!i} onSelect={() => actions.reorder(i, i - 1)}><MoveLeft />Mover para a esquerda</DropdownMenuItem>
          <DropdownMenuItem disabled={i === scenes.length - 1} onSelect={() => actions.reorder(i, i + 1)}><MoveRight />Mover para a direita</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => actions.add(i)}><Plus />Nova cena depois desta</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => actions.duplicate(i)}><Copy />Duplicar cena</DropdownMenuItem>
          <DropdownMenuItem disabled={i === scenes.length - 1} onSelect={() => actions.join(i)}><Merge />Juntar com a próxima</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => actions.remove(i)}><Trash2 />Excluir cena</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>;
  };
  const items = scenes.map(tile);
  if (blankAt !== null) items.splice(blankAt, 0, <li key="blank" className="scene-tile is-current is-blank"><span className="scene-open">{scenes.length ? 'Cena nova' : 'Cena 1'}</span></li>);
  const where = overview || current < 0 ? (!scenes.length ? 'Nenhuma cena' : blankAt !== null ? 'Cena nova' : `${scenes.length} ${scenes.length === 1 ? 'cena' : 'cenas'}`) : `${current + 1} / ${scenes.length}`;
  return <section className="scene-strip" aria-label="Cenas">
    <div className="scene-bar" role="toolbar" aria-label="Controles das cenas">
      <IconButton label="Cena anterior" disabled={!scenes.length || current === 0 && !overview} onClick={() => actions.move(-1)}><ChevronLeft /></IconButton>
      <span className="slides-scene-count" aria-live="polite">{where}</span>
      <IconButton label="Próxima cena" disabled={current === scenes.length - 1 && !overview} onClick={() => actions.move(1)}><ChevronRight /></IconButton>
      <button type="button" className="slides-textbutton" title="Nova cena depois da atual (N)" aria-label="Nova cena" disabled={!scenes.length} onClick={() => actions.add()}><Plus /><span>Nova cena</span></button>
      <span className="scene-space" />
      {blankAt === null && !isLinedUp(scenes) && <button type="button" className="slides-textbutton is-hint" title="Colocar todas as cenas na mesma linha, com a mesma distância" aria-label="Arrumar em linha" onClick={actions.tidy}><GalleryHorizontal /><span>Arrumar em linha</span></button>}
      <button type="button" className="slides-textbutton" title="Ver tudo (0)" aria-label="Ver tudo" disabled={!scenes.length} aria-pressed={overview} onClick={actions.seeAll}><Scan /><span>Ver tudo</span></button>
      <IconButton label={hidden ? 'Mostrar miniaturas' : 'Esconder miniaturas'} onClick={toggle}>{hidden ? <ChevronUp /> : <ChevronDown />}</IconButton>
    </div>
    {!hidden && <ol ref={list} className={`scene-list ${drag ? 'is-dragging' : ''}`} aria-label="Lista de cenas" onPointerMove={moving} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      {items}
      {scenes.length > 0 && <li className="scene-tile is-add"><button type="button" className="scene-open" title="Cena nova no fim" aria-label="Adicionar cena no fim" onClick={() => actions.add(scenes.length - 1)}><Plus /></button></li>}
    </ol>}
  </section>;
}

/** The outline and the number of each scene on the panel, when many are in sight. */
export function SceneFrames({ scenes, current, onOpen }: { scenes: Scene[]; current: number; onOpen?: (index: number) => void }) {
  const zoom = useStore(s => s.transform[2]), pad = Math.min(16 / zoom, 380);
  return <ViewportPortal>{scenes.map(({ ids, box }, i) => {
    const style = { left: box.x - pad, top: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2, borderWidth: 1 / zoom, borderRadius: 10 / zoom, '--unit': `${1 / zoom}px` } as CSSProperties, className = `scene-frame ${i === current ? 'is-current' : ''}`;
    return onOpen ? <button key={[...ids][0]} type="button" className={className} style={style} aria-label={`Abrir cena ${i + 1}`} onClick={() => onOpen(i)}><span>{i + 1}</span></button> : <div key={[...ids][0]} aria-hidden="true" className={className} style={style}><span>{i + 1}</span></div>;
  })}</ViewportPortal>;
}
