import { memo, useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore, ViewportPortal } from '@xyflow/react';
import { Copy, Merge, MoreHorizontal, MoveLeft, MoveRight, Plus, Scan, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { sceneTitle, wholeScene, type Frame } from './scenes';
import { ScenePicture } from './SlidePreview';
import type { SceneItem, SlideNode } from './types';

type Actions = {
  go: (index: number) => void; add: (after: number) => void; reorder: (from: number, to: number) => void;
  duplicate: (index: number) => void; join: (index: number) => void; remove: (index: number) => void; seeAll: () => void;
};
/** `dropAt` is the scene that will get what is being dragged on the panel. */
type Props = { scenes: SceneItem[]; contents: SlideNode[][]; current: number; overview: boolean; dropAt: number | null; actions: Actions };

const same = (a: { nodes: SlideNode[] }, b: { nodes: SlideNode[] }) => a.nodes.length === b.nodes.length
  && a.nodes.every((n, i) => { const o = b.nodes[i]; return n.id === o.id && n.data === o.data && n.position.x === o.position.x && n.position.y === o.position.y && n.width === o.width && n.height === o.height && n.zIndex === o.zIndex; });
/** Drawn again only when something in the scene changes. */
const Thumbnail = memo(ScenePicture, same);

/** The options of a scene. The actions come in a reference, so that these are not drawn again while something moves. */
const SceneMenu = memo(function SceneMenu({ index: i, last, open, setOpen, actions }: { index: number; last: boolean; open: boolean; setOpen: (scene: number | null) => void; actions: MutableRefObject<Actions> }) {
  return <DropdownMenu modal={false} open={open} onOpenChange={next => setOpen(next ? i : null)}>
    <DropdownMenuTrigger asChild><button type="button" className="scene-more" title="Opções da cena" aria-label={`Opções da cena ${i + 1}`}><MoreHorizontal /></button></DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" sideOffset={8} className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
      <DropdownMenuItem onSelect={() => actions.current.duplicate(i)}><Copy />Duplicar cena</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => actions.current.add(i)}><Plus />Nova cena depois desta</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={!i} onSelect={() => actions.current.reorder(i, i - 1)}><MoveLeft />Mover para a esquerda</DropdownMenuItem>
      <DropdownMenuItem disabled={last} onSelect={() => actions.current.reorder(i, i + 1)}><MoveRight />Mover para a direita</DropdownMenuItem>
      <DropdownMenuItem disabled={last} onSelect={() => actions.current.join(i)}><Merge />Juntar com a próxima</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => actions.current.remove(i)}><Trash2 />Excluir cena</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
});

/** The scenes in order, as the audience will see them: click to go to one, drag to change the order. */
export function SceneStrip({ scenes, contents, current, overview, dropAt, actions }: Props) {
  const [menu, setMenu] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; by: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const press = useRef<{ from: number; x: number; y: number; scroll: number; id: number; timer: number; on: boolean; at: number } | null>(null);
  const dragged = useRef(false);
  const latest = useRef(actions); latest.current = actions;

  useEffect(() => {
    const at = list.current, tile = at?.children[current] as HTMLElement | undefined;
    if (!at || !tile || press.current?.on) return;
    const left = tile.offsetLeft, right = left + tile.offsetWidth, room = 40;
    const to = left - room < at.scrollLeft ? left - room : right + room > at.scrollLeft + at.clientWidth ? right + room - at.clientWidth : null;
    if (to !== null) at.scrollTo?.({ left: to, behavior: 'smooth' });
    // With the keyboard on the list, it goes along to the scene that is open.
    if (at.contains(document.activeElement)) tile.querySelector<HTMLElement>('.scene-open')?.focus({ preventScroll: true });
  }, [current, scenes.length]);
  useEffect(() => {
    const at = list.current;
    // The wheel of the mouse only goes up and down, and the list goes to the side.
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !at || at.scrollWidth <= at.clientWidth) return; e.preventDefault(); at.scrollLeft += e.deltaMode ? e.deltaY * 30 : e.deltaY; };
    at?.addEventListener('wheel', wheel, { passive: false });
    return () => at?.removeEventListener('wheel', wheel);
  }, []);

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

  return <section className="scene-strip" aria-label="Cenas">
    <button type="button" className="scene-button" title="Nova cena depois desta (N)" aria-label="Nova cena" onClick={() => actions.add(current)}><Plus /><span>Nova cena</span></button>
    <ol ref={list} className={`scene-list ${drag ? 'is-dragging' : ''}`} aria-label="Lista de cenas" onPointerMove={moving} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      {scenes.map(({ id }, i) => {
        const own = drag?.from === i, aside = drag && !own ? (i > drag.from && i <= drag.to ? -1 : i < drag.from && i >= drag.to ? 1 : 0) : 0, title = sceneTitle(contents[i]), last = i === scenes.length - 1;
        return <li key={id} data-scene={i} className={`scene-tile ${i === current ? 'is-current' : ''} ${own ? 'is-dragged' : ''} ${dropAt === i ? 'is-target' : ''}`} style={{ '--aside': aside, ...(own && { transform: `translateX(${drag.by}px)` }) } as CSSProperties}
          onContextMenu={e => { e.preventDefault(); if (!press.current?.on) { end(false); setMenu(i); } }}>
          <button type="button" className="scene-open" aria-label={`Cena ${i + 1}: ${title}`} title={title} aria-current={i === current ? 'true' : undefined} onPointerDown={e => down(e, i)} onClick={() => { if (!dragged.current) actions.go(i); }}>
            {contents[i].length ? <Thumbnail nodes={contents[i]} /> : 'Vazia'}
          </button>
          <span className="scene-number" aria-hidden="true">{i + 1}</span>
          <SceneMenu index={i} last={last} open={menu === i} setOpen={setMenu} actions={latest} />
        </li>;
      })}
    </ol>
    <button type="button" className="scene-button" title="Ver todas as cenas (0)" aria-label="Ver tudo" aria-pressed={overview} disabled={scenes.length < 2} onClick={actions.seeAll}><Scan /><span>Ver tudo</span></button>
  </section>;
}

/** The screen of each scene on the panel. From far away, clicking on one opens it. */
export function Frames({ frames, contents, current, background, overview, covered, onOpen }: { frames: Frame[]; contents: SlideNode[][]; current: number; background: string; overview: boolean; covered: number; onOpen: (index: number) => void }) {
  const zoom = useStore(s => s.transform[2]), width = useStore(s => s.width), height = useStore(s => s.height);
  const whole = width && height ? wholeScene(frames[current], { width, height }, covered).zoom : zoom, far = overview || zoom < whole * .5, several = frames.length > 1 && (far || zoom < whole * .8);
  return <ViewportPortal><div style={{ '--unit': `${1 / zoom}px` } as CSSProperties}>{frames.map(({ id, x, y, width: w, height: h }, i) => {
    const style = { left: x, top: y, width: w, height: h }, marked = several && i === current ? 'is-current' : '';
    return <div key={id}>
      <div className={`scene-frame ${marked} ${several || i === current ? '' : 'is-away'}`} style={{ ...style, background }}>
        {several && <span>{i + 1}</span>}
        {i === current && !far && !contents[i].length && <p><strong>Cena vazia</strong>Escreva, cole uma imagem ou arraste um arquivo para cá.</p>}
      </div>
      {far && <button type="button" className={`scene-cover ${marked}`} style={style} aria-label={`Abrir cena ${i + 1}`} onClick={() => onOpen(i)} />}
    </div>;
  })}</div></ViewportPortal>;
}
