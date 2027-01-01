import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, Panel, ViewportPortal, applyNodeChanges, useKeyPress, useReactFlow, type NodeChange, type Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, EyeOff, Hand, HelpCircle, ImagePlus, Link2, Loader2, Maximize2, Minimize2, MoreHorizontal, MousePointer2, Pencil, Redo2, Save, Scan, Shapes, Smile, SquarePen, Type, Undo2, Video, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { SlideContext } from './context';
import { boundsOf, boxOf, cameraFor, centerOf, CLOSE_UP, findGroups, levelOf, nearest, place, resizeText, touching, type Box } from './groups';
import { draggedAddress, fileAt, kindOf, prepare } from './incoming';
import { arrange as arrangeNodes, type Arrangement } from './layout';
import { mediaBox, mediaDimensions } from './media';
import { openData } from './open';
import { SlideNode } from './SlideNode';
import { Colors, EmojiPicker, IconButton, LogoPicker, MAX_FONT, SelectionBar, Thickness } from './SlideTools';
import { snapBox, type Guide } from './snap';
import { measureText } from './text';
import { cleanNodes, drawingNode, smoothPath, safeMediaUrl, fitMediaNode, type SlideData, type SlideItem, type Point, type SlideNode as SlideNodeType, type SlideRow } from './types';
import './slides.css';

const nodeTypes = { slide: SlideNode };
const COPY_TYPE = 'application/x-organizafy-slides';
const NEW_TEXT = 'Escreva sua ideia';
/** Kept in the browser once the tools of the full screen were used, so that nothing has to point at them anymore. */
const TOOLS_FOUND = 'organizafyd:slides:tools-found';
/** Kept in the browser, for every presentation: all the videos stay on mute until it is turned off. */
const MUTED = 'organizafyd:slides:muted';
/** The top of the screen, where the mouse finds the buttons while nothing but the slide is shown. */
const TOP = 70;
const MIN_ZOOM = .02, MAX_ZOOM = 5;
/** Not every browser has it, and without it the editor only fills the page. `still` tells if it is wanted when it arrives. */
const askScreen = (still: () => boolean) => void document.documentElement.requestFullscreen?.().then(() => { if (!still()) void document.exitFullscreen().catch(() => undefined); }, () => undefined);
const typing = (target: EventTarget | null) => target instanceof Element && !!target.closest('input:not([type=range],[type=color]),textarea,select,[contenteditable=true],[role=dialog],[role=menu]');
const easing = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
/** For when the camera is already moving, so that it does not seem to stop and start again. */
const arriving = (t: number) => 1 - (1 - t) ** 3;
const onlySelect = (items: SlideNodeType[], ids: Set<string>) => items.map(n => !!n.selected === ids.has(n.id) ? n : { ...n, selected: ids.has(n.id) });
const copies = (items: SlideNodeType[]) => cleanNodes(items).map(n => ({ ...n, id: crypto.randomUUID() }));
/** Always the same function, doing what the last one given would do, so that nothing is drawn again because of it. */
function useStable<A extends unknown[]>(fn: (...args: A) => void) {
  const last = useRef(fn); last.current = fn;
  return useCallback((...args: A) => last.current(...args), []);
}
type Tool = 'select' | 'hand' | 'pencil';
/** On the page, or on the whole screen: with nothing but the slide, or with the tools to edit it. */
type Mode = 'page' | 'slide' | 'edit';
type Snapshot = { title: string; data: SlideData };
type Props = { fitOnOpen?: boolean; row: SlideRow; userId: string; onBack: () => void; onSave: (title: string, data: SlideData) => Promise<boolean>; onUpload: (file: File) => Promise<{ src: string; storagePath: string }>; onDownload?: (data: SlideItem) => Promise<Blob> };
function Canvas({ fitOnOpen = false, row, userId, onBack, onSave, onUpload, onDownload = async ({ src }) => (await fetch(src!)).blob() }: Props) {
  void fitOnOpen;
  const placeholder = useRef<HTMLDivElement>(null);
  const [portalHost] = useState(() => document.createElement('div'));
  const cacheKey = `organizafyd:slides:${userId}:${row.id}`;
  const [initial] = useState<Snapshot>(() => {
    try { const saved = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (saved?.data?.kind === 'slides' && Array.isArray(saved.data.nodes) && saved.at > Date.parse(row.updated_at)) return { title: saved.title, data: openData(saved.data) }; } catch { /* Cloud copy remains available. */ }
    return { title: row.title, data: openData(row.data) };
  });
  const [title, setTitle] = useState(initial.title);
  const [nodes, setNodes] = useState<SlideNodeType[]>(initial.data.nodes);
  const [viewport, setViewport] = useState(initial.data.viewport);
  const [tool, setTool] = useState<Tool>('select');
  const [mode, setMode] = useState<Mode>('page');
  const fullscreen = mode !== 'page', presenting = mode === 'slide';
  const [step, setStep] = useState(0);
  const [overview, setOverview] = useState(false);
  const [idle, setIdle] = useState(false);
  const [atTop, setAtTop] = useState(false);
  const [hint, setHint] = useState(false);
  const [muted, setMuted] = useState(() => { try { return !!localStorage.getItem(MUTED); } catch { return false; } });
  useLayoutEffect(() => {
    const parent = fullscreen ? document.body : placeholder.current;
    parent?.appendChild(portalHost);
    return () => { portalHost.remove(); };
  }, [fullscreen, portalHost]);
  const [editing, setEditing] = useState<string | null>(null);
  const [penColor, setPenColor] = useState('#ffffff');
  const [penWidth, setPenWidth] = useState(16);
  const [ink, setInk] = useState<Point[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [status, setStatus] = useState('Salvo');
  /** Which file is being sent, while there is one. */
  const [uploading, setUploading] = useState(''), [converting, setConverting] = useState('');
  const [linkKind, setLinkKind] = useState<'image' | 'video' | null>(null);
  const [link, setLink] = useState('');
  const [help, setHelp] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const history = useRef<SlideNodeType[][]>([]);
  const future = useRef<SlideNodeType[][]>([]);
  // What is on screen follows these, which already have the last change when the next one starts.
  const nodesRef = useRef(nodes), editingRef = useRef(editing), modeRef = useRef(mode);
  const view = useRef(viewport);
  const stage = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const flow = useReactFlow<SlideNodeType>();
  const callbacks = useRef({ onSave, onUpload, onDownload }); callbacks.current = { onSave, onUpload, onDownload };
  // Looking around is not a change: the position goes along with the next real one.
  const content = (data: SlideData, items: SlideNodeType[]): SlideData => ({ ...data, kind: 'slides', version: 1, nodes: cleanNodes(items), viewport: undefined });
  const serialized = JSON.stringify({ title, data: content(initial.data, nodes) });
  const latest = useRef(serialized); latest.current = serialized;
  const saved = useRef<string>(); saved.current ??= JSON.stringify({ title: row.title, data: content(openData(row.data), openData(row.data).nodes) });
  const pending = useRef<Promise<boolean> | null>(null);
  const selection = nodes.filter(n => n.selected);
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650, touch = window.matchMedia('(pointer: coarse)').matches;

  const apply = (next: SlideNodeType[]) => { nodesRef.current = next; setNodes(next); };
  const setItems = (fn: (items: SlideNodeType[]) => SlideNodeType[]) => apply(fn(nodesRef.current));
  const write = (id: string | null) => { editingRef.current = id; setEditing(id); };
  const turned = useRef(0);
  const turn = (to: Mode) => { turned.current = performance.now(); modeRef.current = to; setMode(to); };
  /** The second half of a double click on a button that has already changed what is under the mouse. */
  const spare = (e: { detail: number }) => e.detail > 1 && performance.now() - turned.current < 600;
  const deselect = () => { write(null); setItems(items => onlySelect(items, new Set())); };

  // --- Camera
  const screen = () => { const r = stage.current?.getBoundingClientRect(); return { width: r?.width || 1000, height: r?.height || 600 }; };
  const cleaning = useRef(0);
  /**
   * On some computers the browser repaints only part of what moved and leaves pieces of it behind. Changing
   * the color under the panel, which is never seen, makes it repaint all of it: now and once it stops.
   */
  const repaint = () => {
    const flip = () => { const at = stage.current; if (at) at.style.backgroundColor = at.style.backgroundColor === 'rgb(1, 1, 1)' ? 'rgb(0, 0, 0)' : 'rgb(1, 1, 1)'; };
    flip(); clearTimeout(cleaning.current); cleaning.current = window.setTimeout(flip, 150);
  };
  useEffect(() => () => clearTimeout(cleaning.current), []);
  /** Where the camera is going and when it arrives. A press of the mouse stops it halfway. */
  const flight = useRef<{ to: Viewport; until: number } | null>(null);
  const flying = () => !!flight.current && performance.now() < flight.current.until;
  /** Someone zoomed or moved the view since it was last placed by itself: it stays where they left it. */
  const moved = useRef(false);
  const moveTo = (to: Viewport, ms = duration, ease = easing) => {
    // Already there: nothing to wait for.
    if (Math.abs(view.current.zoom / to.zoom - 1) < .001 && Math.hypot(view.current.x - to.x, view.current.y - to.y) < 1) ms = 0;
    const trip = ms ? { to, until: performance.now() + ms } : null;
    flight.current = trip;
    if (trip) setTimeout(() => { if (flight.current === trip && Math.abs(view.current.zoom / to.zoom - 1) < .01 && Math.abs(view.current.x - to.x) < 2) flight.current = null; }, ms + 60);
    void flow.setViewport(to, { duration: ms, ease, interpolate: 'linear' });
  };
  const fly = (box: Box, ms = duration, closest?: number) => {
    const size = screen(), { x, y, zoom } = cameraFor(box, size, closest);
    moved.current = false;
    moveTo({ x: size.width / 2 - x * zoom, y: size.height / 2 - y * zoom, zoom }, ms);
  };
  /** Zooms while the camera is still on its way: it goes on to the same place, but closer or farther. `x` and `y` are what stays still on screen. */
  const zoomOnTheWay = useStable((by: number, x: number, y: number) => {
    const { to, until } = flight.current!, zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, to.zoom * by));
    moved.current = true;
    moveTo({ x: x - (x - to.x) * zoom / to.zoom, y: y - (y - to.y) * zoom / to.zoom, zoom }, Math.max(180, until - performance.now()), arriving);
  });
  const resume = () => { if (flight.current) moveTo(flight.current.to, 300); };
  /** Where the camera is, or where it will be when it arrives. */
  const target = () => flying() ? flight.current!.to : view.current;
  /** The part of the panel that is on screen. */
  const seen = (v = target()): Box => { const size = screen(); return { x: -v.x / v.zoom, y: -v.y / v.zoom, width: size.width / v.zoom, height: size.height / v.zoom }; };
  /** The scale used for editing, which is the same for everything that fits. */
  const usual = () => cameraFor({ x: 0, y: 0, width: 0, height: 0 }, screen()).zoom;
  /** The view stays where it is. Only when these elements would not be seen it moves, and no more than it has to. */
  const reveal = (ids: Set<string>, ms = duration / 2, growing = false) => {
    const items = nodesRef.current.filter(n => ids.has(n.id)), box = boundsOf(items.map(boxOf)), { width, height } = screen(), from = target();
    if (!box || modeRef.current === 'slide') return;
    // What is being written has to be readable.
    if (items.some(n => n.id === editingRef.current && n.data.fontSize * from.zoom < 16)) return fly(box, ms);
    const side = Math.min(40, width * .05), top = 64 + (modeRef.current === 'edit' ? bar.current?.getBoundingClientRect().height ?? 0 : 0), zoom = Math.max(MIN_ZOOM, Math.min(from.zoom, (width - 2 * side) / box.width, (height - top - side) / box.height));
    const x = width / 2 - (width / 2 - from.x) * zoom / from.zoom, y = height / 2 - (height / 2 - from.y) * zoom / from.zoom;
    const inside = (start: number, size: number, low: number, high: number) => start < low ? low - start : start + size > high ? high - start - size : 0;
    const dx = inside(x + box.x * zoom, box.width * zoom, side, width - side), dy = inside(y + box.y * zoom, box.height * zoom, top, height - side);
    if (!dx && !dy && zoom === from.zoom) return;
    // Closer than that there is no room for one more thing: it goes back to that scale, with what is around.
    if (!growing && from.zoom > usual() * 1.05) {
      const around = boundsOf(findGroups(nodesRef.current).filter(g => items.some(n => g.ids.has(n.id))).map(g => g.box))!;
      return fly(cameraFor(around, screen()).zoom < usual() ? box : around, ms);
    }
    moved.current = true;
    const { x: cx, y: cy } = centerOf(box), far = Math.abs(dx) > width || Math.abs(dy) > height;
    moveTo(far ? { x: width / 2 - cx * zoom, y: height / 2 - cy * zoom, zoom } : { x: x + dx, y: y + dy, zoom }, ms);
  };
  /** Walk along the panel, in screens. */
  const pan = (x: number, y: number) => { const { width, height } = screen(), from = target(); setOverview(false); moved.current = true; moveTo({ ...from, x: from.x - x * width, y: from.y - y * height }, duration && 200); };
  const back = useRef<Viewport | null>(null);
  const seeAll = () => {
    const box = boundsOf(nodesRef.current.map(boxOf));
    if (!box) return;
    if (!overview) back.current = target();
    deselect(); setOverview(true); fly(box);
  };
  /** Everything at once, and then back to where one was. */
  const toggleAll = () => { if (!overview) seeAll(); else if (presenting) go(step); else if (back.current) { setOverview(false); moveTo(back.current); } };
  /** What is shown while presenting, one after the other: the things that are close together. */
  const stops = useMemo(() => presenting ? findGroups(nodes) : [], [nodes, presenting]);
  const go = (index: number, ms = duration) => {
    const all = findGroups(nodesRef.current), to = Math.max(0, Math.min(all.length - 1, index));
    if (!all.length) return;
    setStep(to); setOverview(false);
    fly(all[to].box, ms, CLOSE_UP);
  };

  // --- Changes
  const checkpoint = () => { history.current = [...history.current.slice(-59), cleanNodes(nodesRef.current)]; future.current = []; setHistoryVersion(v => v + 1); };
  const change = (fn: (n: SlideNodeType[]) => SlideNodeType[]) => { checkpoint(); apply(fn(nodesRef.current)); };
  /** Strokes that are being drawn together, such as the line and the tip of an arrow. */
  const sketch = useRef<{ id: string; strokes: Point[][]; color: string; width: number } | null>(null);
  const travel = (from: typeof history, to: typeof history) => {
    const now = cleanNodes(nodesRef.current), same = JSON.stringify(now); let next = from.current.pop();
    // Steps where nothing changed in the end are not worth a click.
    while (next && JSON.stringify(next) === same) next = from.current.pop();
    setHistoryVersion(v => v + 1);
    if (!next) return;
    sketch.current = null; to.current.push(now); write(null); apply(next);
    // What was undone has to be seen.
    const old = new Map(now.map(n => [n.id, JSON.stringify(n)])), changed = next.filter(n => old.get(n.id) !== JSON.stringify(n)).map(n => ({ id: n.id, box: boxOf(n) })), area = seen();
    if (changed.length && !changed.some(n => touching(n.box, area))) reveal(new Set([nearest(changed, centerOf(area))!.id]));
  };
  const undo = () => travel(history, future), redo = () => travel(future, history);
  const mediaSize = (id: string, src: string | undefined, width: number, height: number) => {
    const fit = (items: SlideNodeType[]) => {
      let changed = false;
      const next = items.map(node => {
        const fitted = node.id === id && node.data.src === src ? fitMediaNode(node, width, height) : node;
        if (fitted !== node) changed = true;
        return fitted;
      });
      return changed ? next : items;
    };
    setItems(fit);
    // Loading dimensions is not an editing action. Keep undo/redo frames consistent.
    history.current = history.current.map(fit);
    future.current = future.current.map(fit);
  };
  /** Change what affects the size of a text, and the size with it. */
  const reshape = (items: SlideNodeType[], node: SlideNodeType, data: Partial<SlideItem>) => {
    const next = { ...node.data, ...data };
    const size = next.kind === 'text' && next.tight ? measureText(next, next.autoWidth ? undefined : boxOf(node).width) : null;
    return size ? resizeText(items, node.id, size, data) : items.map(n => n.id === node.id ? { ...n, data: { ...n.data, ...data } } : n);
  };
  const updateSelected = (items: SlideNodeType[], data: Partial<SlideItem>) => items.filter(n => n.selected).reduce((all, chosen) => reshape(all, all.find(n => n.id === chosen.id)!, data), items);
  const patch = (data: Partial<SlideItem>) => change(items => updateSelected(items, data));
  const setTextSize = (value: number, record = true) => {
    if (record) checkpoint();
    apply(updateSelected(nodesRef.current, { fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(value))) }));
  };

  /** Add elements, keeping their arrangement: at a point, or where one is looking. */
  const insert = (items: SlideNodeType[], { at, writing = false, copy = false }: { at?: Point; writing?: boolean; copy?: boolean } = {}) => {
    if (!items.length) return;
    const ids = new Set(items.map(n => n.id)), { x, y } = centerOf(boundsOf(items.map(boxOf))!), area = seen(), before = nodesRef.current;
    const faraway = target().zoom < Math.min(.5, usual() * .6);
    const next = at ? [...before, ...items.map(n => ({ ...n, position: { x: n.position.x + at.x - x, y: n.position.y + at.y - y } }))] : place(before, items, area, { faraway, copy });
    // A file that took long to arrive does not interrupt what is being written, nor who is only showing the slide.
    if (editingRef.current || modeRef.current === 'slide') return change(() => next);
    change(() => onlySelect(next, ids));
    setTool('select'); setOverview(false); write(writing ? items[0].id : null); reveal(ids);
  };
  const create = (data: Partial<SlideItem> & Pick<SlideItem, 'kind'>, width: number, height: number): SlideNodeType => ({ id: crypto.randomUUID(), type: 'slide', position: { x: 0, y: 0 }, width, height, style: { width, height }, data: { color: '#ffffff', background: 'transparent', fontSize: 24, ...data } });
  const textNode = (text = NEW_TEXT, fontSize = 88) => {
    const data = { kind: 'text', text, fontSize, bold: true, tight: true, autoWidth: true, align: 'center', color: '#ffffff', background: 'transparent' } as const;
    const size = measureText(data) ?? { width: 620, height: 100 };
    return create(data, size.width, size.height);
  };
  const addText = (at?: Point) => insert([textNode()], { at: at && onLine(at), writing: true });
  const edit = (id: string | null) => {
    const was = editingRef.current; write(id);
    // A text without words cannot be seen, and would only get in the way.
    if (!id && was) setItems(items => items.some(n => n.id === was && !n.data.text?.trim()) ? items.filter(n => n.id !== was) : items);
  };
  const caption = () => {
    const target = nodesRef.current.find(n => n.selected);
    if (!target) return;
    const box = boxOf(target), text = textNode('Título', 64), size = boxOf(text), x = box.x + (box.width - size.width) / 2, others = nodesRef.current.filter(n => n.data.kind !== 'drawing').map(boxOf).filter(b => !touching(b, box));
    let y = box.y - size.height - 36;
    // Above the titles that are already there.
    for (let hit: Box | undefined; (hit = others.find(b => touching(b, { ...size, x, y })));) y = hit.y - size.height - 36;
    change(items => onlySelect([...items, { ...text, position: { x, y } }], new Set([text.id])));
    write(text.id); reveal(new Set([text.id]));
  };
  const addMedia = async (kind: 'image' | 'video', src: string, name: string, source: File | string, storagePath?: string, at?: Point) => {
    const { data, ...box } = mediaBox(await mediaDimensions(kind, source));
    const node = create({ kind, src, storagePath, name, ...data }, box.width, box.height);
    if (mounted.current) insert([node], { at });
    return node.id;
  };
  /** Files are sent and go into the panel one after the other. */
  const queue = useRef(Promise.resolve()), sending = useRef(0);
  const inTurn = <T,>(job: () => Promise<T>, text = '') => {
    sending.current++;
    const turn = queue.current.then(() => { if (mounted.current) setUploading(text); return job(); });
    queue.current = turn.then(() => {}, () => {}).then(() => { if (!--sending.current && mounted.current) setUploading(''); });
    return turn;
  };
  /** Videos that are being converted, all at the same time, and how much of each is done. */
  const going = useRef(new Map<object, number>()), stop = useRef(new AbortController());
  const progress = (key: object, percent?: number) => {
    const all = going.current;
    if (percent === undefined) all.delete(key); else all.set(key, percent);
    // Those that are done still count, or the total would go back.
    if ([...all.values()].every(done => done === 100)) all.clear();
    if (mounted.current) setConverting(all.size ? `Convertendo ${all.size > 1 ? `${all.size} vídeos` : 'vídeo'}… ${Math.floor([...all.values()].reduce((a, b) => a + b) / all.size)}%` : '');
  };
  const convert = async (file: File | Promise<File>, started?: () => void) => {
    const key = {};
    if (file instanceof Promise) progress(key, 0);
    try {
      const ready = await prepare(await file, percent => { started?.(); progress(key, percent); }, stop.current.signal);
      if (going.current.has(key)) progress(key, 100);
      return ready;
    } catch (error) { progress(key); throw error; }
  };
  const cancel = () => { stop.current.abort(); stop.current = new AbortController(); };
  const failed = (what: string, error: unknown) => {
    if (!mounted.current || error instanceof DOMException && error.name === 'AbortError') return;
    const detail = error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Tente novamente.';
    toast.error(`${what}: ${detail}`);
  };
  const upload = (files: FileList | File[], at?: Point) => {
    const list = Array.from(files).flatMap<{ file: File; kind: 'image' | 'video'; ready: Promise<File>; converting: Promise<void> }>(file => {
      const kind = kindOf(file);
      if (!kind) toast.error(`Formato não aceito: ${file.name}`);
      else if (file.size > 50 * 1024 * 1024) toast.error(`${file.name}: o limite é 50 MB por arquivo.`);
      else { let started = () => {}; const converting = new Promise<void>(resolve => { started = resolve; }), ready = convert(file, started); return [{ file, kind, ready, converting }]; }
      return [];
    });
    const added: string[] = [];
    const send = (first: number): Promise<void> => inTurn(async () => {
      for (let i = first; i < list.length; i++) {
        const { file, kind, ready, converting } = list[i];
        // A conversion takes long. What was added later goes first, and the rest of these goes on, in order, when it is done.
        if (await Promise.race([ready.then(() => false, () => false), converting.then(() => true)])) return void ready.catch(() => {}).then(() => send(i));
        if (!mounted.current) return;
        setUploading(list.length > 1 ? `Enviando ${i + 1} de ${list.length}…` : 'Enviando arquivo…');
        try {
          const media = await ready, { src, storagePath } = await callbacks.current.onUpload(media);
          if (mounted.current) added.push(await addMedia(kind, src, file.name, media, storagePath, added.length ? undefined : at));
        } catch (error) { failed(`Não foi possível adicionar ${file.name}`, error); }
      }
      if (mounted.current && added.length > 1 && !editingRef.current) { const ids = new Set(added); setItems(items => onlySelect(items, ids)); reveal(ids); }
    });
    if (list.length) void send(0);
  };
  /** What was dragged from another page without its file, which is looked for where it is. */
  const fetchDragged = (address: string, at?: Point) => inTurn(async () => {
    const file = await fileAt(address).catch(() => null), link = safeMediaUrl(address);
    if (!mounted.current) return;
    if (file) upload([file], at);
    else if (link && await mediaDimensions('image', link)) await addMedia('image', link, 'Imagem', link, undefined, at);
    else toast.error('Não foi possível pegar essa imagem do outro site. Salve no computador e arraste o arquivo, ou copie a imagem e cole aqui com Ctrl+V.');
  }, 'Buscando imagem…');
  /** Makes a video that is already in the panel one that every browser shows. */
  const convertNode = async (id: string) => {
    const find = () => nodesRef.current.find(n => n.id === id), node = find();
    if (!node) return;
    try {
      const ready = await convert(callbacks.current.onDownload(node.data).then(blob => new File([blob], node.data.name || 'video.mp4', { type: 'video/mp4' })));
      if (!mounted.current || !find()) return;
      const media = await inTurn(() => callbacks.current.onUpload(ready), 'Enviando arquivo…');
      if (mounted.current && find()) change(items => items.map(n => n.id === id ? { ...n, data: { ...n.data, ...media } } : n));
    } catch (error) { failed('Não foi possível converter o vídeo', error); }
  };
  const remove = () => { if (!nodesRef.current.some(n => n.selected)) return; change(ns => ns.filter(n => !n.selected)); write(null); };
  const duplicate = () => insert(copies(nodesRef.current.filter(n => n.selected)), { copy: true });
  const layer = (to: 'front' | 'back') => change(ns => ns.map(n => n.selected ? { ...n, zIndex: to === 'front' ? Math.max(0, ...ns.map(i => i.zIndex || 0)) + 1 : Math.min(0, ...ns.map(i => i.zIndex || 0)) - 1 } : n));
  const arrange = (mode: Arrangement) => {
    const ids = new Set(nodesRef.current.filter(n => n.selected).map(n => n.id));
    change(items => arrangeNodes(items, ids, mode)); reveal(ids);
  };

  // --- Saving
  async function flush(): Promise<boolean> {
    if (pending.current) return pending.current;
    const run = async () => {
      while (saved.current !== latest.current) {
        const value = latest.current;
        const next: Snapshot = JSON.parse(value);
        next.data.viewport = view.current;
        if (mounted.current) setStatus('Salvando…');
        try {
          const ok = await callbacks.current.onSave(next.title.trim() || 'Sem título', next.data);
          if (!ok) { if (mounted.current) setStatus('Falha ao salvar — tente novamente'); return false; }
        } catch { if (mounted.current) setStatus('Falha ao salvar — tente novamente'); return false; }
        saved.current = value;
      }
      try { localStorage.removeItem(cacheKey); } catch { /* Optional recovery cache. */ }
      if (mounted.current) setStatus('Salvo');
      return true;
    };
    pending.current = run();
    try { return await pending.current; } finally { pending.current = null; }
  }
  const flushRef = useRef(flush); flushRef.current = flush;
  useEffect(() => {
    if (serialized === saved.current) return;
    setStatus('Alterações pendentes');
    try { const draft: Snapshot = JSON.parse(serialized); draft.data.viewport = view.current; localStorage.setItem(cacheKey, JSON.stringify({ ...draft, at: Date.now() })); } catch { /* beforeunload still guards cloud failures. */ }
    const timer = window.setTimeout(() => void flushRef.current(), 900);
    return () => clearTimeout(timer);
  }, [serialized, cacheKey]);
  useEffect(() => {
    mounted.current = true;
    const warn = (e: BeforeUnloadEvent) => { if (saved.current !== latest.current || sending.current || going.current.size) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { mounted.current = false; cancel(); window.removeEventListener('beforeunload', warn); void flushRef.current(); };
  }, []);

  // --- Full screen
  /**
   * The browser leaves the full screen to show the window where files are chosen, and only accepts going back
   * at the next click or key. Until then the editor fills the page.
   */
  const files = useRef<'choosing' | 'chosen' | null>(null);
  const choose = (input: HTMLInputElement | null) => { if (document.fullscreenElement || files.current) files.current = 'choosing'; input?.click(); };
  /** What is being looked at: what is selected, if it is on screen, or what is closest to the middle. */
  const lookingAt = () => {
    const all = findGroups(nodesRef.current), area = seen(), chosen = nodesRef.current.find(n => n.selected && touching(boxOf(n), area));
    return Math.max(0, all.indexOf((chosen ? all.find(g => g.ids.has(chosen.id)) : nearest(all, centerOf(area)))!));
  };
  /** While presenting: what was last shown or, if someone moved the view away from it, what is there instead. */
  const here = () => moved.current && !(stops[step] && touching(stops[step].box, seen())) ? lookingAt() : step;
  /** Nothing but the slide, starting from what was being looked at. */
  const hideTools = () => {
    edit(null);
    const at = lookingAt();
    deselect(); setTool('hand'); setStep(at); turn('slide');
    if (!fullscreen) requestAnimationFrame(() => { if (overview) seeAll(); else go(at, 0); });
    else if (!overview) go(at);
  };
  /** The tools over what is on screen, which stays as it is. */
  const showTools = () => {
    if (presenting) try { localStorage.setItem(TOOLS_FOUND, '1'); } catch { /* Then they are pointed at again. */ }
    setTool('select'); turn('edit');
  };
  const wanted = useCallback(() => mounted.current && modeRef.current !== 'page', []);
  const enter = () => { askScreen(wanted); if (nodesRef.current.length) hideTools(); else showTools(); };
  const leave = () => {
    edit(null);
    // Back to the scale used for editing, unless someone chose another one.
    const group = findGroups(nodesRef.current)[presenting ? here() : lookingAt()];
    if (group && !overview && (presenting || !moved.current)) fly(group.box, 0);
    if (presenting) setOverview(false);
    setTool('select'); turn('page');
  };
  const leaveRef = useRef(leave); leaveRef.current = leave;
  useEffect(() => {
    if (!fullscreen) return;
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const changed = () => { if (document.fullscreenElement) files.current = null; else if (!files.current) leaveRef.current(); };
    const again = (e: Event) => {
      if (!files.current || (e instanceof KeyboardEvent && e.key === 'Escape')) return;
      // The page is in use, so that window is closed. What was pressed acts first: it may open it again, or leave.
      files.current = 'chosen';
      setTimeout(() => { if (files.current !== 'chosen') return; if (document.fullscreenElement) files.current = null; else askScreen(wanted); });
    };
    document.addEventListener('fullscreenchange', changed); window.addEventListener('pointerup', again, true); window.addEventListener('keydown', again, true);
    return () => {
      files.current = null; document.body.style.overflow = before;
      document.removeEventListener('fullscreenchange', changed); window.removeEventListener('pointerup', again, true); window.removeEventListener('keydown', again, true);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [fullscreen, wanted]);
  useEffect(() => {
    if (!presenting) return;
    let timer = 0, last = '', found = false;
    // The pointer only shows while it is being moved, and the buttons only when it goes to the top. A finger touches there.
    const awake = (e: PointerEvent) => {
      const at = `${e.screenX},${e.screenY}`, moved = !!last && last !== at, top = e.clientY < TOP; last = at;
      if (e.pointerType === 'touch' ? e.type !== 'pointerup' : !moved) return;
      setIdle(false); setAtTop(top); clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), top ? 3000 : 1200);
    };
    // Zooming does not stop the camera on the way, which would leave it between two things.
    const area = stage.current, wheel = (e: WheelEvent) => {
      if (!flight.current || performance.now() >= flight.current.until) return;
      e.preventDefault(); e.stopPropagation();
      const { left, top } = area!.getBoundingClientRect();
      zoomOnTheWay(2 ** (-e.deltaY * (e.deltaMode === 1 ? .05 : e.deltaMode ? 1 : .002)), e.clientX - left, e.clientY - top);
    };
    area?.addEventListener('wheel', wheel, { capture: true, passive: false });
    // Until the tools were used once, the buttons are there for a while at the start. A finger cannot look for them.
    try { found = !touch && !!localStorage.getItem(TOOLS_FOUND); } catch { /* Shown every time. */ }
    setHint(!found); const hide = window.setTimeout(() => setHint(false), 5000);
    setIdle(true); setAtTop(false); document.body.classList.add('slides-presenting');
    window.addEventListener('pointermove', awake); window.addEventListener('pointerup', awake);
    return () => { clearTimeout(timer); clearTimeout(hide); setIdle(false); setHint(false); area?.removeEventListener('wheel', wheel, { capture: true }); document.body.classList.remove('slides-presenting'); window.removeEventListener('pointermove', awake); window.removeEventListener('pointerup', awake); };
  }, [presenting, touch, zoomOnTheWay]);
  useEffect(() => {
    if (!presenting) return;
    const ids = stops[step]?.ids;
    stage.current?.querySelectorAll('video').forEach(video => { if (!ids?.has(video.closest('.react-flow__node')?.getAttribute('data-id') ?? '')) video.pause(); });
    // Only going on to the next thing stops a video, not an edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, step]);
  // Keep the same thing in the middle when the space available changes.
  const resized = useRef((_size: { width: number; height: number }, _old: { width: number; height: number }) => {});
  resized.current = (size, old) => {
    if (presenting && !moved.current) { if (overview) seeAll(); else go(step, 0); return; }
    const scale = (s: typeof size) => Math.min(s.width / 1920, s.height / 1080);
    const fitted = (v: Viewport) => { const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * scale(size) / scale(old))); return { x: size.width / 2 - (old.width / 2 - v.x) / v.zoom * zoom, y: size.height / 2 - (old.height / 2 - v.y) / v.zoom * zoom, zoom }; };
    if (back.current) back.current = fitted(back.current);
    moveTo(fitted(target()), 0);
  };
  useEffect(() => {
    const target = stage.current;
    if (!target) return;
    let old = target.getBoundingClientRect();
    const observer = new ResizeObserver(() => { const size = target.getBoundingClientRect(); if (!size.width || !size.height || (size.width === old.width && size.height === old.height)) return; if (old.width && old.height) resized.current(size, old); old = size; });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  /** Open where it was left, at the right size for this screen, and never on an empty part of the panel. */
  const openAt = () => fly(nearest(findGroups(nodesRef.current), centerOf(seen()))?.box ?? { x: 0, y: 0, width: 0, height: 0 }, 0);
  const swipe = useRef<Viewport | null>(null);
  /** After a gesture while presenting. Only a drag to the side goes on to the next thing; anything else stays as it was left. */
  const settle = (from: Viewport, to: Viewport, e: Event) => {
    const stop = stops[step], dx = to.x - from.x, dy = to.y - from.y;
    if (dx || dy || from.zoom !== to.zoom) moved.current = true;
    if (!stop || (from.zoom !== to.zoom && (e.type === 'wheel' || !flight.current))) { flight.current = null; return; }
    // On the way the zoom is still changing, but it counts as being there.
    const closer = to.zoom / cameraFor(stop.box, screen(), CLOSE_UP).zoom, whole = !!flight.current || (closer < 1.005 && closer > .9);
    // There is no button to leave, and a phone has no Esc key: a finger dragged down leaves.
    if ('changedTouches' in e && closer < 1.05 && dy > 110 && dy > 2 * Math.abs(dx)) return leave();
    if (!overview && whole && Math.abs(dx) >= 50 && Math.abs(dx) >= Math.abs(dy)) {
      const closest = stops.indexOf(nearest(stops, centerOf(seen(to)))!), next = dx < 0 ? Math.max(closest, step + 1) : Math.min(closest, step - 1);
      if (stops[next]) return go(next, 450);
    }
    resume();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const command = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
      // Zooms the slide and not the page, which would put everything back in its place.
      if (presenting && !e.altKey && ['+', '=', '-', '_'].includes(e.key)) {
        e.preventDefault(); const closer = e.key === '+' || e.key === '=';
        if (flying()) return zoomOnTheWay(closer ? 1.2 : 1 / 1.2, screen().width / 2, screen().height / 2);
        flight.current = null; moved.current = true; void (closer ? flow.zoomIn : flow.zoomOut)({ duration: duration / 4 }); return;
      }
      if (command) {
        if (letter === 's') { e.preventDefault(); void flushRef.current(); }
        else if (letter === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
        else if (letter === 'y') { e.preventDefault(); redo(); }
        else if (!presenting && letter === 'd') { e.preventDefault(); duplicate(); }
        else if (!presenting && letter === 'a') { e.preventDefault(); selectAll(); }
        return;
      }
      // The keys that move a slider are its own.
      if (e.altKey || (e.target instanceof HTMLInputElement && /^(Arrow|Home|End|Page)/.test(e.key))) return;
      const button = e.target instanceof Element && !!e.target.closest('button') && (e.key === 'Enter' || e.key === ' ');
      if (e.key === 'Escape') {
        if (drawing) toggleDrawing();
        else if (selection.length && !presenting) deselect();
        else if (fullscreen) leave();
        write(null); return;
      }
      if (button) return;
      if (letter === 'f') { if (e.repeat) return; if (fullscreen) leave(); else enter(); return; }
      if (letter === 'e' && fullscreen) { if (e.repeat) return; if (presenting) showTools(); else hideTools(); return; }
      if (letter === 'p') { toggleDrawing(); return; }
      if (letter === '0') { toggleAll(); return; }
      if (letter === 'm') { if (!e.repeat) toggleMuted(); return; }
      const forward = ['PageDown', 'ArrowRight', 'ArrowDown'].includes(e.key), backward = ['PageUp', 'ArrowLeft', 'ArrowUp'].includes(e.key), by = forward ? 1 : -1;
      if (presenting) {
        if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); go(e.key === 'Home' ? 0 : stops.length - 1); }
        else if (forward || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(overview ? step : here() + 1); }
        else if (backward || e.key === 'Backspace') { e.preventDefault(); go(overview ? step : here() - 1); }
        return;
      }
      const axis = e.key === 'ArrowUp' || e.key === 'ArrowDown' ? 'y' : 'x';
      if (selection.length && e.key.startsWith('Arrow')) {
        e.preventDefault(); if (!e.repeat) checkpoint();
        const steps = (e.shiftKey ? 40 : 4) * by;
        setItems(items => items.map(n => n.selected ? { ...n, position: { ...n.position, [axis]: n.position[axis] + steps } } : n));
      } else if (forward || backward) { e.preventDefault(); const screens = (e.key.startsWith('Page') ? .8 : .25) * by; pan(axis === 'x' ? screens : 0, axis === 'y' ? screens : 0); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const all = findGroups(nodesRef.current), end = all[e.key === 'Home' ? 0 : all.length - 1]; if (end) { setOverview(false); fly(end.box); } }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
      else if (e.key === 'Enter' && selection.length === 1 && selection[0].data.kind === 'text') { e.preventDefault(); checkpoint(); write(selection[0].id); }
      else if (letter === 't') { e.preventDefault(); addText(); }
      else if (letter === 'v') setTool('select');
      else if (letter === 'h') setTool('hand');
      else if (e.key === ' ') e.preventDefault();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  const selectAll = () => setItems(items => onlySelect(items, new Set(items.map(n => n.id))));
  useEffect(() => {
    const copy = (e: ClipboardEvent) => {
      const chosen = nodesRef.current.filter(n => n.selected);
      if (presenting || typing(e.target) || !chosen.length || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData(COPY_TYPE, JSON.stringify(cleanNodes(chosen)));
      e.clipboardData.setData('text/plain', chosen.map(n => n.data.text).filter(Boolean).join('\n'));
      if (e.type === 'cut') remove();
    };
    const paste = (e: ClipboardEvent) => {
      if (presenting || typing(e.target) || !e.clipboardData) return;
      const copied = e.clipboardData.getData(COPY_TYPE), text = e.clipboardData.getData('text/plain').trim(), files = Array.from(e.clipboardData.files);
      if (!copied && !files.length && !text) return;
      e.preventDefault();
      if (copied) { try { insert(copies(JSON.parse(copied)), { copy: true }); } catch { toast.error('Não foi possível colar.'); } }
      else if (files.length) upload(files);
      else insert([textNode(text.slice(0, 5000), text.length > 120 ? 44 : 88)]);
    };
    window.addEventListener('copy', copy); window.addEventListener('cut', copy); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('copy', copy); window.removeEventListener('cut', copy); window.removeEventListener('paste', paste); };
  });

  // --- Pointer
  const point = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  /** Close to the line where other things are counts as on it. */
  const onLine = (p: Point): Point => {
    const levels = findGroups(nodesRef.current).map(g => levelOf(g, nodesRef.current)), [y] = levels.sort((a, b) => Math.abs(a - p.y) - Math.abs(b - p.y));
    return Math.abs(y - p.y) < 40 / flow.getZoom() ? { x: p.x, y } : p;
  };
  const dragged = useRef(false);
  useEffect(() => {
    // Anywhere on the page, or the browser would leave it to open the file. What is dragged from the page itself is not a new image, and a link can still go into a text field.
    const brings = (e: DragEvent) => !!e.dataTransfer && !dragged.current && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list') && !(e.target as Element).closest?.('input,textarea,[contenteditable]'));
    const start = () => { dragged.current = true; }, end = () => { dragged.current = false; };
    const over = (e: DragEvent) => { if (brings(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!brings(e)) return;
      e.preventDefault();
      const at = stage.current?.contains(e.target as Element) ? onLine(point(e)) : undefined, { files } = e.dataTransfer!;
      if (files.length) return upload(files, at);
      const address = draggedAddress(e.dataTransfer!);
      if (address) void fetchDragged(address, at);
    };
    const events = { dragstart: start, dragend: end, dragover: over, drop };
    for (const [name, act] of Object.entries(events)) window.addEventListener(name, act as EventListener);
    return () => { for (const [name, act] of Object.entries(events)) window.removeEventListener(name, act as EventListener); };
  });
  const inkRef = useRef<Point[]>([]);
  const drawing = tool === 'pencil';
  const finishInk = () => {
    const stroke = inkRef.current; inkRef.current = []; setInk([]);
    if (!stroke.length) return;
    const old = sketch.current, previous = old && nodesRef.current.find(n => n.id === old.id);
    const near = previous && old.color === penColor && old.width === penWidth && stroke.some(p => { const b = boxOf(previous); return p.x > b.x - 50 && p.x < b.x + b.width + 50 && p.y > b.y - 50 && p.y < b.y + b.height + 50; });
    const strokes = near ? [...old.strokes, stroke] : [stroke], node = drawingNode(strokes, penColor, penWidth);
    if (near) node.id = old.id;
    sketch.current = { id: node.id, strokes, color: penColor, width: penWidth };
    change(ns => near ? ns.map(n => n.id === node.id ? { ...node, zIndex: n.zIndex } : n) : [...ns, node]);
  };
  const toggleMuted = () => {
    setMuted(!muted);
    try { if (muted) localStorage.removeItem(MUTED); else localStorage.setItem(MUTED, '1'); } catch { /* Then it lasts while this is open. */ }
  };
  const toggleDrawing = () => { sketch.current = null; if (!drawing) deselect(); setTool(t => t === 'pencil' ? (presenting ? 'hand' : 'select') : 'pencil'); };
  /** The lines where the other things are, which do not change while something is dragged. */
  const lines = useRef<Box[] | null>(null);
  const startDrag = () => { checkpoint(); lines.current = null; };
  const onNodesChange = useCallback((changes: NodeChange<SlideNodeType>[]) => {
    if (changes.some(c => c.type === 'position' || c.type === 'dimensions')) repaint();
    const moves = changes.flatMap(c => c.type === 'position' && c.position && c.dragging !== undefined ? [c] : []);
    if (moves.length) {
      const items = nodesRef.current, ids = new Map(moves.map(m => [m.id, m.position!]));
      const box = boundsOf(items.filter(n => ids.has(n.id)).map(n => ({ ...boxOf(n), ...ids.get(n.id)! })));
      if (box) {
        const others = items.filter(n => !ids.has(n.id)), area = seen(flow.getViewport());
        lines.current ??= findGroups(others).map(g => ({ x: g.box.x, width: g.box.width, y: levelOf(g, others), height: 0 }));
        const snapped = snapBox(box, [...others.map(boxOf).filter(b => touching(b, area)), ...lines.current], 7 / flow.getZoom());
        moves.forEach(m => { m.position = { x: m.position!.x + snapped.delta.x, y: m.position!.y + snapped.delta.y }; });
        setGuides(moves[0].dragging ? snapped.guides : []);
      }
      if (!moves[0].dragging) lines.current = null;
    }
    setItems(items => applyNodeChanges(changes, items));
    // Everything it uses is kept in references, so it never has to change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow]);
  const clickNode = useStable((e: ReactMouseEvent, n: SlideNodeType) => {
    // A click on the slide never moves it. It only lets a trip go on, which the press of the mouse stopped.
    if (presenting) resume();
    // A plain click picks one element out of a group.
    else if (tool === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey && nodesRef.current.filter(i => i.selected).length > 1) setItems(items => onlySelect(items, new Set([n.id])));
  });
  // Holding space moves the panel, even over the elements. On a phone, one finger on an empty place does.
  const spaceHeld = useKeyPress('Space');
  const convertLast = useRef(convertNode); convertLast.current = convertNode;
  // What the elements need. They are drawn again only when they change, and not every time something else moves.
  const forNodes = {
    mediaSize: useStable(mediaSize), convert: useCallback((id: string) => convertLast.current(id), []), checkpoint: useStable(checkpoint), edit: useStable(edit),
    patch: useStable((id: string, text: string) => { const node = nodesRef.current.find(n => n.id === id); if (node) { setItems(items => reshape(items, node, { text })); reveal(new Set([id]), 0, true); } }),
    scaleText: useStable((id: string, scale: number, fontSize: number) => setItems(items => items.map(n => n.id === id ? { ...n, data: { ...n.data, fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(fontSize * scale * 10) / 10)) } } : n))),
    // After the panel has applied the new width, which would bring back the old height.
    widenText: useStable((id: string, width: number) => queueMicrotask(() => setItems(items => items.map(n => { if (n.id !== id) return n; const data = { ...n.data, autoWidth: false }, height = n.data.tight ? measureText(data, width)?.height : undefined; return { ...n, data, ...(height && { height, style: { ...n.style, height } }) }; })))),
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const context = useMemo(() => ({ ...forNodes, presenting, editing, muted }), [presenting, editing, muted]);

  /** After a click with the mouse, the space bar is for moving the panel and not for pressing the same button again. */
  const release = (e: ReactMouseEvent) => { const at = document.activeElement; if (e.detail && at instanceof HTMLButtonElement && e.currentTarget.contains(at)) at.blur(); };
  const saving = <span role="status" className="slides-save-status text-xs text-muted-foreground">{status}</span>;
  const steps = <><IconButton label="Desfazer" disabled={!history.current.length} onClick={undo}><Undo2 /></IconButton><IconButton label="Refazer" disabled={!future.current.length} onClick={redo}><Redo2 /></IconButton></>;
  const editor = <div className={`slides-editor ${fullscreen ? 'is-fullscreen' : ''} ${presenting ? 'is-presenting' : ''} ${presenting && idle && !drawing ? 'is-idle' : ''}`} data-testid="slides-editor" onClick={release}>
    {!fullscreen && <header className="slides-header">
      <IconButton label="Voltar aos slides" disabled={!!(uploading || converting)} onClick={async () => { if (await flush()) onBack(); }}><ArrowLeft /></IconButton>
      <input aria-label="Título da apresentação" maxLength={140} value={title} onChange={e => setTitle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none" />
      {saving}
      <IconButton label="Salvar agora" onClick={() => void flush()}><Save /></IconButton>
      {steps}
      <button type="button" className="slides-full silver-button" title="Tela cheia (F)" onClick={e => { if (!spare(e)) enter(); }}><Maximize2 />Tela cheia</button>
    </header>}
    {!presenting && <div ref={bar} className="slides-bar"><div className="slides-quickbar" role="toolbar" aria-label="Adicionar ao slide">
      <IconButton label="Selecionar e mover objetos (V)" active={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 /></IconButton>
      <IconButton label="Mover painel (H)" active={tool === 'hand'} onClick={() => setTool('hand')}><Hand /></IconButton>
      <span className="slides-toolbar-divider" aria-hidden="true" />
      <button type="button" title="Texto (T)" onClick={() => addText()}><Type />Texto</button>
      <button type="button" onClick={() => choose(imageInput.current)}><ImagePlus />Imagem</button>
      <button type="button" onClick={() => choose(videoInput.current)}><Video />Vídeo</button>
      <EmojiPicker icon={<Smile />} onPick={emoji => insert([create({ kind: 'emoji', emoji }, 300, 300)])} />
      <button type="button" title="Desenhar (P)" aria-pressed={tool === 'pencil'} onClick={toggleDrawing}><Pencil />Desenhar</button>
      <LogoPicker icon={<Shapes />} onPick={(icon, name) => insert([create({ kind: 'logo', icon, name }, 220, 220)])} />
      <button type="button" className="slides-mute ml-auto" title="Deixar todos os vídeos no mudo (M)" aria-pressed={muted} onClick={toggleMuted}>{muted ? <VolumeX /> : <Volume2 />}Mudo</button>
      <button type="button" title="Ver tudo (0)" aria-pressed={overview} disabled={!nodes.length} onClick={toggleAll}><Scan />Ver tudo</button>
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-tool" title="Mais opções" aria-label="Mais opções"><MoreHorizontal /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => { setLink(''); setLinkKind('image'); }}><Link2 />Imagem ou vídeo por link</DropdownMenuItem>
          <DropdownMenuItem disabled={!nodes.length} onSelect={selectAll}><MousePointer2 />Selecionar tudo</DropdownMenuItem>
          <DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setHelp(true)}><HelpCircle />Como usar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {fullscreen && <div className="slides-screen" role="toolbar" aria-label="Tela cheia">
      {saving}{steps}
      <button type="button" className="slides-textbutton" title="Esconder as ferramentas (E)" onClick={e => { if (!spare(e)) hideTools(); }}><EyeOff />Esconder ferramentas</button>
      <button type="button" className="slides-full silver-button" title="Sair da tela cheia (Esc)" onClick={e => { if (!spare(e)) leave(); }}><Minimize2 />Sair da tela cheia</button>
    </div>}</div>}
    <div ref={stage} className={`slides-stage is-${tool}`}
      onDoubleClick={e => { if (!presenting && tool === 'select' && e.target instanceof Element && e.target.classList.contains('react-flow__pane')) addText(point(e)); }}>
      <ReactFlow<SlideNodeType> nodes={nodes} edges={[]} nodeTypes={nodeTypes}
        defaultViewport={initial.data.viewport} minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM}
        onInit={openAt}
        onNodesChange={onNodesChange} onNodeDragStart={startDrag} onSelectionDragStart={startDrag}
        onMove={(_, v) => { view.current = v; repaint(); }}
        onMoveStart={(e, v) => { if (!e) return; swipe.current = v; if (!presenting) { flight.current = null; moved.current = true; setOverview(false); } }}
        onMoveEnd={(e, v) => { view.current = v; setViewport(v); if (!e) return; if (presenting && swipe.current) settle(swipe.current, v, e); swipe.current = null; }}
        nodesDraggable={!presenting && tool === 'select' && !spaceHeld} nodesConnectable={false} disableKeyboardA11y multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        elementsSelectable={!presenting && tool === 'select'} elevateNodesOnSelect={false}
        panOnDrag={tool === 'hand' || presenting || touch ? true : [1, 2]}
        selectionOnDrag={!presenting && tool === 'select' && !touch} panActivationKeyCode={presenting ? null : 'Space'}
        zoomOnScroll zoomOnPinch zoomOnDoubleClick={false} deleteKeyCode={null} paneClickDistance={4}
        onPaneClick={() => { write(null); if (presenting) resume(); }}
        onNodeClick={clickNode}
        style={{ backgroundColor: initial.data.background || '#000000' }} aria-label="Painel livre de slides">
        {initial.data.showGrid === true && !presenting && <Background color="hsl(0 0% 15%)" gap={26} size={1} />}
        <ViewportPortal>{guides.map((guide, i) => <div key={i} className="slides-guide" style={guide.axis === 'x' ? { left: guide.at, top: guide.from, height: guide.to - guide.from, borderLeftWidth: 1 / flow.getZoom() } : { top: guide.at, left: guide.from, width: guide.to - guide.from, borderTopWidth: 1 / flow.getZoom() }} />)}</ViewportPortal>
        {drawing && <svg className="slides-ink" width="100%" height="100%" aria-label="Área para desenhar"
          onPointerDown={e => { if (e.button !== 0 || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); inkRef.current = [point(e)]; setInk(inkRef.current); }}
          onPointerMove={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; inkRef.current = [...inkRef.current, point(e)]; setInk(inkRef.current); }}
          onPointerUp={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; e.currentTarget.releasePointerCapture(e.pointerId); finishInk(); }}
          onPointerCancel={() => { inkRef.current = []; setInk([]); }}>
          {ink.length > 0 && <g transform={`translate(${flow.getViewport().x},${flow.getViewport().y}) scale(${flow.getViewport().zoom})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={smoothPath(ink)} stroke={penColor} strokeWidth={penWidth} />
          </g>}
        </svg>}
        {!presenting && !nodes.length && <div className="slides-empty"><strong>Uma tela. Todas as suas ideias.</strong><p>Escreva, cole uma imagem ou arraste um arquivo para cá.</p></div>}
        {presenting ? <span className="slides-step sr-only" aria-live="polite">{overview ? 'Tudo' : `${step + 1} / ${stops.length}`}</span>
          : drawing ? <Panel position="top-center"><div className="slides-selection" role="toolbar" aria-label="Opções do desenho"><Colors label="Cor do lápis" value={penColor} onChange={setPenColor} /><Thickness value={penWidth} onChange={setPenWidth} /><button type="button" className="slides-textbutton" onClick={toggleDrawing}>Pronto</button></div></Panel>
          : selection.length > 0 && !editing && <Panel position="top-center"><SelectionBar selection={selection} patch={patch} setTextSize={setTextSize} checkpoint={checkpoint} caption={caption} arrange={arrange} layer={layer} duplicate={duplicate} remove={remove} /></Panel>}
        {!presenting && (uploading || converting) && <Panel position="bottom-center"><div className="slides-sending" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{converting || uploading}{converting && <button type="button" onClick={cancel}>Cancelar</button>}</div></Panel>}
        {presenting && (hint || atTop && !idle) && <Panel position="top-right"><div className="slides-mini" role="toolbar" aria-label="Tela cheia"
          // A finger at the top of the screen makes the buttons appear under it, and that touch is not for them.
          onPointerDown={e => { e.currentTarget.dataset.pressed = 'true'; }} onClickCapture={e => { if (e.detail && !e.currentTarget.dataset.pressed) { e.stopPropagation(); release(e); } }}>
          {nodes.some(n => n.data.kind === 'video') && <button type="button" className="slides-mute" title="Deixar todos os vídeos no mudo (M)" aria-label="Mudo" aria-pressed={muted} onClick={toggleMuted}>{muted ? <VolumeX /> : <Volume2 />}</button>}
          <button type="button" title="Editar em tela cheia (E)" onClick={e => { if (!spare(e)) showTools(); }}><SquarePen />Editar</button>
          <button type="button" title="Sair da tela cheia (Esc)" onClick={e => { if (!spare(e)) leave(); }}><Minimize2 />Sair</button>
        </div></Panel>}
      </ReactFlow>
    </div>
    <input hidden multiple ref={imageInput} type="file" accept="image/*" onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <input hidden multiple ref={videoInput} type="file" accept="video/*,.mkv,.avi,.wmv,.flv,.mts,.m2ts" onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <Dialog open={!!linkKind} onOpenChange={open => { if (!open) setLinkKind(null); }}><DialogContent><DialogHeader><DialogTitle>Imagem ou vídeo por link</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Use o endereço direto de uma imagem ou vídeo. Links de páginas do YouTube e Instagram não são arquivos de vídeo.</p><select className="rounded border border-border bg-secondary p-2" aria-label="Tipo de mídia" value={linkKind || 'image'} onChange={e => setLinkKind(e.target.value as 'image' | 'video')}><option value="image">Imagem</option><option value="video">Vídeo</option></select><input aria-label="Endereço da mídia" placeholder="https://…" className="rounded border border-border bg-secondary p-2" value={link} onChange={e => setLink(e.target.value)} /><button className="rounded bg-primary p-2 text-primary-foreground" onClick={() => { const url = safeMediaUrl(link); if (!url) return toast.error('Informe um endereço http ou https válido.'); void addMedia(linkKind!, url, 'Mídia por link', url); setLinkKind(null); }}>Adicionar</button></DialogContent></Dialog>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent><DialogHeader><DialogTitle>Como usar</DialogTitle></DialogHeader><ul className="list-disc space-y-2 pl-4 text-sm">
      <li>O painel é livre e não tem fim. Arraste cada coisa para onde quiser.</li>
      <li>Texto, Imagem, Vídeo, Emoji e Logo entram na parte do painel que você está vendo, ao lado do que já está lá.</li>
      <li>Você também pode colar (Ctrl+V) ou arrastar arquivos, e dar dois cliques no fundo para escrever ali.</li>
      <li>Em Desenhar, faça setas, círculos e rabiscos à mão, por cima de qualquer coisa. Aperte Pronto quando terminar.</li>
      <li>Para andar pelo painel, segure Espaço e arraste, ou use as setas do teclado. A roda do mouse dá zoom. Ver tudo (0) mostra o painel inteiro; aperte de novo para voltar.</li>
      <li>Tela cheia (F) mostra só o slide, a partir do que você está vendo. Use as setas do teclado ou arraste para o lado para ir passando, sempre com o zoom certo. O que está perto aparece junto e o que está longe aparece depois. Esc sai.</li>
      <li>Para editar em tela cheia, leve o mouse ao topo da tela e clique em Editar, ou aperte E. Aperte E de novo para esconder as ferramentas. No celular, toque no topo da tela.</li>
      <li>Na tela cheia, a roda do mouse e as teclas + e - dão zoom, e a tela fica onde você deixar. Clicar não mexe na tela, só toca ou pausa um vídeo. Home volta para o começo, 0 mostra tudo e P liga o lápis. No celular, arraste para baixo para sair.</li>
      <li>Mudo (M) tira o som de todos os vídeos, em todas as apresentações, e continua assim até você desligar.</li>
      <li>Ctrl+Z desfaz. Tudo é salvo sozinho.</li>
    </ul></DialogContent></Dialog>
  </div>;
  void historyVersion; void viewport;
  return <SlideContext.Provider value={context}><div ref={placeholder} />{createPortal(editor, portalHost)}</SlideContext.Provider>;
}
// Keep one portal host stable so entering the full screen never remounts the canvas.

export function SlidesEditor(props: Props) { return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>; }
