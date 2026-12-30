import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, Panel, ViewportPortal, applyNodeChanges, useReactFlow, type NodeChange, type Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, GalleryHorizontal, Hand, HelpCircle, ImagePlus, Link2, Maximize2, Minimize2, MoreHorizontal, MousePointer2, MoveLeft, MoveRight, Pencil, Play, Plus, Redo2, Save, Scan, Shapes, Smile, Trash2, Type, Undo2, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { SlideContext } from './context';
import { gridNodes } from './layout';
import { mediaBox, mediaDimensions } from './media';
import { appendTo, boundsOf, boxOf, cameraFor, centerOf, CLOSE_UP, findScenes, lineAt, lineUp, lineUpScenes, moveScene, openData, resizeInScene, SCENE_GAP, closeGap, separate, startScene, type Box, type Scene } from './scenes';
import { SlideNode } from './SlideNode';
import { Colors, EmojiPicker, IconButton, LogoPicker, MAX_FONT, SelectionBar, Thickness } from './SlideTools';
import { snapBox, type Guide } from './snap';
import { measureText } from './text';
import { cleanNodes, drawingNode, smoothPath, safeMediaUrl, fitMediaNode, type SlideData, type SlideItem, type Point, type SlideNode as SlideNodeType, type SlideRow } from './types';
import './slides.css';

const nodeTypes = { slide: SlideNode };
const COPY_TYPE = 'application/x-organizafy-slides';
const NEW_TEXT = 'Escreva sua ideia';
const typing = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,[contenteditable=true],[role=dialog],[role=menu]');
const easing = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
type Tool = 'select' | 'hand' | 'pencil';
type Snapshot = { title: string; data: SlideData };
/** An empty scene waiting for its first element. The scenes after it step aside meanwhile. */
type Blank = { at: Point; moved: Set<string>; room: number };
type Props = { fitOnOpen?: boolean; row: SlideRow; userId: string; onBack: () => void; onSave: (title: string, data: SlideData) => Promise<boolean>; onUpload: (file: File) => Promise<{ src: string; storagePath: string }> };
function Canvas({ fitOnOpen = false, row, userId, onBack, onSave, onUpload }: Props) {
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
  const [presenting, setPresenting] = useState(false);
  const [step, setStep] = useState(0);
  const [overview, setOverview] = useState(false);
  const [idle, setIdle] = useState(false);
  const [corner, setCorner] = useState(false);
  const [editingFullscreen, setEditingFullscreen] = useState(false);
  const fullscreen = presenting || editingFullscreen;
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
  const [blank, setBlank] = useState<Blank | null>(null);
  const [status, setStatus] = useState('Salvo');
  const [uploading, setUploading] = useState(false);
  const [linkKind, setLinkKind] = useState<'image' | 'video' | null>(null);
  const [link, setLink] = useState('');
  const [help, setHelp] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const history = useRef<SlideNodeType[][]>([]);
  const future = useRef<SlideNodeType[][]>([]);
  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const blankRef = useRef(blank); blankRef.current = blank;
  const view = useRef(viewport);
  const stage = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const flow = useReactFlow<SlideNodeType>();
  const callbacks = useRef({ onSave, onUpload }); callbacks.current = { onSave, onUpload };
  // Looking around is not a change: the position goes along with the next real one.
  const content = (data: SlideData, items: SlideNodeType[]): SlideData => ({ ...data, kind: 'slides', version: 1, nodes: cleanNodes(items), viewport: undefined });
  const serialized = JSON.stringify({ title, data: content(initial.data, nodes) });
  const latest = useRef(serialized); latest.current = serialized;
  const saved = useRef<string>(); saved.current ??= JSON.stringify({ title: row.title, data: content(openData(row.data), openData(row.data).nodes) });
  const pending = useRef<Promise<boolean> | null>(null);
  const selection = nodes.filter(n => n.selected);
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650;

  // --- Camera and scenes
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
  /** While the camera is on its way: when it arrives. A press of the mouse stops it halfway. */
  const flight = useRef<{ box: Box; closest?: number; until: number } | null>(null);
  /** Someone zoomed or dragged while presenting: the view stays where they left it. */
  const moved = useRef(false);
  /** The element shown up close in a presentation with a single scene. */
  const closeUp = useRef<string | null>(null);
  const fly = (box: Box, ms = duration, closest?: number) => {
    const size = screen(), { x, y, zoom } = cameraFor(box, size, closest), trip = ms ? { box, closest, until: performance.now() + ms } : null;
    moved.current = false; flight.current = trip;
    if (trip) setTimeout(() => { if (flight.current === trip && Math.abs(view.current.zoom / zoom - 1) < .01 && Math.abs(view.current.x - size.width / 2 + x * zoom) < 2) flight.current = null; }, ms + 60);
    void flow.setViewport({ x: size.width / 2 - x * zoom, y: size.height / 2 - y * zoom, zoom }, { duration: ms, ease: easing, interpolate: 'linear' });
  };
  const resume = () => { if (flight.current) fly(flight.current.box, 300, flight.current.closest); };
  const scenes = useMemo(() => findScenes(nodes), [nodes]);
  const middle = (v = view.current) => { const size = screen(); return { x: (size.width / 2 - v.x) / v.zoom, y: (size.height / 2 - v.y) / v.zoom }; };
  const zoomedOut = (all: Scene[]) => all.length > 1 && view.current.zoom < cameraFor(all[0].box, screen()).zoom * .6 && view.current.zoom < .5;
  /** An element of the scene the camera went to, until someone moves the panel by hand. */
  const focus = useRef<string | null>(null);
  /** The scene being worked on: the one with the selection or the one in the middle of the screen. */
  const activeScene = (all: Scene[]): Scene | undefined => {
    const chosen = nodesRef.current.find(n => n.selected);
    if (chosen) return all.find(s => s.ids.has(chosen.id));
    if (blankRef.current || overview || zoomedOut(all)) return undefined;
    const reached = focus.current && all.find(s => s.ids.has(focus.current!));
    if (reached) return reached;
    const at = middle(), half = screen().width / view.current.zoom / 2;
    const distance = ({ box }: Scene) => Math.hypot(Math.max(box.x - at.x, 0, at.x - box.x - box.width), Math.max(box.y - at.y, 0, at.y - box.y - box.height));
    const nearest = [...all].sort((a, b) => distance(a) - distance(b))[0];
    return nearest && distance(nearest) < half * .7 ? nearest : undefined;
  };
  const apply = (next: SlideNodeType[]) => { nodesRef.current = next; setNodes(next); };
  const closeBlank = () => {
    const old = blankRef.current;
    if (!old) return;
    blankRef.current = null; setBlank(null);
    if (old.room) apply(nodesRef.current.map(n => old.moved.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x - old.room } } : n));
  };
  const go = (index: number, ms = duration) => {
    closeBlank();
    const all = findScenes(nodesRef.current);
    if (!all.length) return;
    const to = Math.max(0, Math.min(all.length - 1, index));
    setStep(to); setOverview(false); closeUp.current = null; [focus.current] = all[to].ids;
    if (!presenting) deselect();
    fly(all[to].box, ms, presenting ? CLOSE_UP : undefined);
  };
  const deselect = () => { setEditing(null); if (nodesRef.current.some(n => n.selected)) apply(nodesRef.current.map(n => ({ ...n, selected: false }))); };
  const seeAll = () => {
    closeBlank();
    const box = boundsOf(nodesRef.current.map(boxOf)), all = findScenes(nodesRef.current), from = presenting ? undefined : activeScene(all);
    if (!box) return;
    if (from) setStep(all.indexOf(from));
    deselect(); focus.current = null; setOverview(true); fly(box);
  };
  const reveal = (id: string) => { const scene = findScenes(nodesRef.current).find(s => s.ids.has(id)); if (scene) { focus.current = id; fly(scene.box); } };
  const active = activeScene(scenes), index = presenting ? step : active ? scenes.indexOf(active) : -1;
  const move = (by: 1 | -1) => {
    if (overview) return go(step);
    if (presenting) return go(step + by);
    if (index >= 0) return go(index + by);
    const at = blank ? blank.at.x : middle().x, after = findScenes(nodesRef.current).findIndex(s => centerOf(s.box).x >= at);
    go(by > 0 ? (after < 0 ? scenes.length - 1 : after) : (after < 0 ? scenes.length - 1 : after - 1));
  };
  const newScene = () => {
    closeBlank();
    const all = findScenes(nodesRef.current), from = activeScene(all) ?? all[all.length - 1];
    if (!from) return;
    const { y } = centerOf(from.box), right = from.box.x + from.box.width;
    const following = lineAt(all, y).filter(s => s.box.x >= right);
    const room = following.length ? Math.max(0, SCENE_GAP * 2.3 - (following[0].box.x - right)) : 0;
    const next: Blank = { at: { x: right + 1, y }, moved: new Set(following.flatMap(s => [...s.ids])), room };
    setEditing(null); setTool('select'); setOverview(false);
    apply(nodesRef.current.map(n => ({ ...n, selected: false, position: next.moved.has(n.id) ? { ...n.position, x: n.position.x + room } : n.position })));
    focus.current = null; blankRef.current = next; setBlank(next);
    fly({ x: right + SCENE_GAP * 1.15 - 300, y: y - 200, width: 600, height: 400 });
  };

  // --- Changes
  const checkpoint = () => { history.current = [...history.current.slice(-59), cleanNodes(nodesRef.current)]; future.current = []; setHistoryVersion(v => v + 1); };
  const change = (fn: (n: SlideNodeType[]) => SlideNodeType[]) => { checkpoint(); apply(fn(nodesRef.current)); };
  /** Strokes that are being drawn together, such as the line and the tip of an arrow. */
  const sketch = useRef<{ id: string; strokes: Point[][]; color: string; width: number } | null>(null);
  const travel = (from: typeof history, to: typeof history) => { closeBlank(); sketch.current = null; const next = from.current.pop(); if (!next) return; to.current.push(cleanNodes(nodesRef.current)); apply(next); setEditing(null); setHistoryVersion(v => v + 1); };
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
    setNodes(fit);
    // Loading dimensions is not an editing action. Keep undo/redo frames consistent.
    history.current = history.current.map(fit);
    future.current = future.current.map(fit);
  };
  /** Change what affects the size of a text, and the size with it. */
  const reshape = (items: SlideNodeType[], node: SlideNodeType, data: Partial<SlideItem>) => {
    const next = { ...node.data, ...data };
    const size = next.kind === 'text' && next.tight ? measureText(next, next.autoWidth ? undefined : boxOf(node).width) : null;
    return size ? resizeInScene(items, node.id, size, data) : items.map(n => n.id === node.id ? { ...n, data: { ...n.data, ...data } } : n);
  };
  const updateSelected = (items: SlideNodeType[], data: Partial<SlideItem>) => items.filter(n => n.selected).reduce((all, chosen) => reshape(all, all.find(n => n.id === chosen.id)!, data), items);
  const patch = (data: Partial<SlideItem>) => change(items => updateSelected(items, data));
  const setTextSize = (value: number, record = true) => {
    if (record) checkpoint();
    apply(updateSelected(nodesRef.current, { fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(value))) }));
  };
  const onlySelect = (items: SlideNodeType[], ids: Set<string>) => items.map(n => ({ ...n, selected: ids.has(n.id) }));

  /** Add elements together, keeping their arrangement: beside the current scene, in the empty one or at a point. */
  const insert = (items: SlideNodeType[], options: { at?: Point; after?: Scene; edit?: boolean } = {}) => {
    if (!items.length) return;
    const box = boundsOf(items.map(boxOf))!, empty = blankRef.current;
    closeBlank();
    const before = nodesRef.current, all = findScenes(before), scene = options.after || empty ? undefined : activeScene(all);
    const group: SlideNodeType = { ...items[0], id: 'group', position: { x: box.x, y: box.y }, width: box.width, height: box.height };
    const last = all[all.length - 1];
    const placed = options.at ? [...before, { ...group, position: { x: options.at.x - box.width / 2, y: options.at.y - box.height / 2 } }]
      : scene ? appendTo(before, scene, group)
      : startScene(before, group, options.after ? { x: options.after.box.x + options.after.box.width + 1, y: centerOf(options.after.box).y } : empty?.at ?? (last && zoomedOut(all) ? { x: Infinity, y: centerOf(last.box).y } : all.length ? middle() : { x: 0, y: 0 }));
    const { position } = placed.find(n => n.id === 'group')!;
    const added = items.map(n => ({ ...n, position: { x: n.position.x - box.x + position.x, y: n.position.y - box.y + position.y } }));
    change(() => onlySelect([...placed.filter(n => n.id !== 'group'), ...added], new Set(items.map(n => n.id))));
    setTool('select'); setOverview(false); setEditing(options.edit ? items[0].id : null);
    if (!options.at) reveal(items[0].id);
  };
  const create = (data: Partial<SlideItem> & Pick<SlideItem, 'kind'>, width: number, height: number): SlideNodeType => ({ id: crypto.randomUUID(), type: 'slide', position: { x: 0, y: 0 }, width, height, style: { width, height }, data: { color: '#ffffff', background: 'transparent', fontSize: 24, ...data } });
  const textNode = (text = NEW_TEXT, fontSize = 88) => {
    const data = { kind: 'text', text, fontSize, bold: true, tight: true, autoWidth: true, align: 'center', color: '#ffffff', background: 'transparent' } as const;
    const size = measureText(data) ?? { width: 620, height: 100 };
    return create(data, size.width, size.height);
  };
  const fresh = useRef<{ id: string; width: number } | null>(null);
  const addText = (at?: Point) => { const node = textNode(); fresh.current = { id: node.id, width: node.width! }; insert([node], { at: at && onLine(at), edit: true }); };
  const edit = (id: string | null) => {
    setEditing(id);
    if (id || !editing) return;
    const node = nodesRef.current.find(n => n.id === editing);
    if (node && fresh.current?.id === editing) { apply(closeGap(nodesRef.current, editing, fresh.current.width - boxOf(node).width)); fresh.current = null; }
    reveal(editing);
  };
  const caption = () => {
    const target = nodesRef.current.find(n => n.selected);
    if (!target) return;
    const box = boxOf(target), text = textNode('Título', 64), size = boxOf(text);
    change(items => onlySelect([...items, { ...text, position: { x: box.x + (box.width - size.width) / 2, y: box.y - size.height - 36 } }], new Set([text.id])));
    setEditing(text.id); reveal(text.id);
  };
  const addMedia = async (kind: 'image' | 'video', src: string, name: string, source: File | string, storagePath?: string, at?: Point) => {
    const { data, ...box } = mediaBox(await mediaDimensions(kind, source));
    const node = create({ kind, src, storagePath, name, ...data }, box.width, box.height);
    if (mounted.current) insert([node], { at });
    return node.id;
  };
  const upload = async (files: FileList | File[] | null, at?: Point) => {
    if (!files?.length || uploading) return;
    setUploading(true);
    const added: string[] = [];
    try {
      for (const file of Array.from(files)) {
        if (!/^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|ogg|quicktime))$/.test(file.type)) { toast.error(`Formato não aceito: ${file.name}`); continue; }
        if (file.size > 50 * 1024 * 1024) { toast.error(`${file.name}: o limite é 50 MB por arquivo.`); continue; }
        try { const media = await callbacks.current.onUpload(file); if (mounted.current) added.push(await addMedia(file.type.startsWith('image/') ? 'image' : 'video', media.src, file.name, file, media.storagePath, added.length ? undefined : at)); }
        catch (error) { const detail = error instanceof Error ? error.message : (error && typeof error === "object" && "message" in error ? String(error.message) : "Tente novamente."); toast.error(`Não foi possível enviar ${file.name}: ${detail}`); }
      }
      if (mounted.current && added.length > 1) apply(onlySelect(nodesRef.current, new Set(added)));
    } finally { if (mounted.current) setUploading(false); }
  };
  const copies = (items: SlideNodeType[]) => cleanNodes(items).map(n => ({ ...n, id: crypto.randomUUID() }));
  const remove = () => { if (!nodesRef.current.some(n => n.selected)) return; change(ns => ns.filter(n => !n.selected)); setEditing(null); };
  const duplicate = () => insert(copies(nodesRef.current.filter(n => n.selected)));
  const layer = (to: 'front' | 'back') => change(ns => ns.map(n => n.selected ? { ...n, zIndex: to === 'front' ? Math.max(0, ...ns.map(i => i.zIndex || 0)) + 1 : Math.min(0, ...ns.map(i => i.zIndex || 0)) - 1 } : n));
  const arrange = (mode: 'row' | 'column' | 'grid' | 'separate') => {
    const ids = new Set(nodesRef.current.filter(n => n.selected).map(n => n.id)), [first] = [...ids];
    change(ns => mode === 'grid' ? gridNodes(ns) : mode === 'separate' ? separate(ns, ids) : lineUp(ns, ids, mode === 'row' ? 'x' : 'y'));
    if (mode === 'separate') seeAll(); else reveal(first);
  };
  const sceneNodes = (scene: Scene) => nodesRef.current.filter(n => scene.ids.has(n.id));
  const shiftScene = (by: -1 | 1) => { const id = active && [...active.ids][0]; if (!id) return; change(ns => moveScene(ns, index, by)); reveal(id); };
  const removeScene = () => {
    if (!active) return;
    const next = lineAt(scenes, centerOf(active.box).y).find(s => s.box.x > active.box.x + active.box.width), by = next ? next.box.x - active.box.x : 0;
    const after = new Set(next ? lineAt(scenes, centerOf(active.box).y).filter(s => s.box.x >= next.box.x).flatMap(s => [...s.ids]) : []);
    change(ns => ns.filter(n => !active.ids.has(n.id)).map(n => after.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x - by } } : n));
    setEditing(null); go(Math.min(index, scenes.length - 2));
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
    const warn = (e: BeforeUnloadEvent) => { if (saved.current !== latest.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { mounted.current = false; window.removeEventListener('beforeunload', warn); void flushRef.current(); };
  }, []);
  useEffect(() => {
    if (!fullscreen) return;
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, [fullscreen]);

  // --- Presenting
  const present = () => {
    closeBlank(); setEditing(null); setTool('hand'); setPresenting(true); setStep(0); setOverview(false);
    apply(nodesRef.current.map(n => ({ ...n, selected: false })));
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    const first = findScenes(nodesRef.current)[0];
    if (first) requestAnimationFrame(() => fly(first.box, 0, CLOSE_UP));
  };
  const leave = () => {
    // Back to the scale used for editing, where all scenes have the same one.
    const scene = findScenes(nodesRef.current)[step]; if (scene && !overview) fly(scene.box, 0);
    setPresenting(false); setTool('select'); setOverview(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };
  const leaveRef = useRef(leave); leaveRef.current = leave;
  useEffect(() => {
    if (!presenting) return;
    let entered = !!document.fullscreenElement, timer = 0, last = '';
    const screenChange = () => { if (document.fullscreenElement) entered = true; else if (entered) leaveRef.current(); };
    // The pointer only shows while it is being moved, and the tiny controls only when it goes to their corner.
    const awake = (e: PointerEvent) => {
      const at = `${e.screenX},${e.screenY}`, moved = !!last && last !== at; last = at;
      if (!moved || e.pointerType === 'touch') return;
      setIdle(false); setCorner(e.clientX > window.innerWidth - 200 && e.clientY > window.innerHeight - 90);
      clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 1200);
    };
    // Zooming waits for the camera to arrive, instead of stopping it between two scenes.
    const wait = (e: WheelEvent) => { if (flight.current && performance.now() < flight.current.until) { e.preventDefault(); e.stopPropagation(); } };
    const area = stage.current; area?.addEventListener('wheel', wait, { capture: true, passive: false });
    setIdle(true); setCorner(false); document.body.classList.add('slides-presenting');
    document.addEventListener('fullscreenchange', screenChange); window.addEventListener('pointermove', awake);
    return () => { clearTimeout(timer); setIdle(false); area?.removeEventListener('wheel', wait, { capture: true }); document.body.classList.remove('slides-presenting'); document.removeEventListener('fullscreenchange', screenChange); window.removeEventListener('pointermove', awake); };
  }, [presenting]);
  useEffect(() => {
    if (!presenting) return;
    const ids = scenes[step]?.ids;
    stage.current?.querySelectorAll('video').forEach(video => { if (!ids?.has(video.closest('.react-flow__node')?.getAttribute('data-id') ?? '')) video.pause(); });
    // Only a change of scene stops a video, not an edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, step]);
  // Keep the same thing in the middle when the space available changes.
  const resized = useRef((_size: { width: number; height: number }, _old: { width: number; height: number }) => {});
  resized.current = (size, old) => {
    if (presenting && !moved.current) { if (overview) seeAll(); else go(step, 0); return; }
    const v = view.current, scale = (s: typeof size) => Math.min(s.width / 1920, s.height / 1080), zoom = Math.min(5, Math.max(.02, v.zoom * scale(size) / scale(old)));
    void flow.setViewport({ x: size.width / 2 - (old.width / 2 - v.x) / v.zoom * zoom, y: size.height / 2 - (old.height / 2 - v.y) / v.zoom * zoom, zoom });
  };
  useEffect(() => {
    const target = stage.current;
    if (!target) return;
    let old = target.getBoundingClientRect();
    const observer = new ResizeObserver(() => { const size = target.getBoundingClientRect(); if (!size.width || !size.height || (size.width === old.width && size.height === old.height)) return; if (old.width && old.height) resized.current(size, old); old = size; });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  /** Open on the scene that was last seen, at the right size for this screen. */
  const openAt = () => {
    const all = findScenes(nodesRef.current), at = initial.data === row.data ? middle() : { x: -Infinity, y: 0 };
    if (all.length) fly(all.reduce((best, s) => Math.abs(centerOf(s.box).x - at.x) < Math.abs(centerOf(best.box).x - at.x) ? s : best).box, 0);
  };
  const swipe = useRef<Viewport | null>(null);
  /** After a gesture while presenting. Only a drag to the side of a whole scene changes the scene; anything else stays as it was left. */
  const settle = (from: Viewport, to: Viewport, e: Event) => {
    const all = findScenes(nodesRef.current), scene = all[step], dx = to.x - from.x, dy = to.y - from.y;
    if (dx || dy || from.zoom !== to.zoom) moved.current = true;
    if (!scene || (from.zoom !== to.zoom && (e.type === 'wheel' || !flight.current))) { flight.current = null; return; }
    // On the way to a scene the zoom is still changing, but it counts as being there.
    const closer = to.zoom / cameraFor(scene.box, screen(), CLOSE_UP).zoom, whole = flight.current ? !closeUp.current : closer < 1.005 && closer > .9;
    // There is no button to leave, and a phone has no Esc key: a finger dragged down leaves.
    if ('changedTouches' in e && closer < 1.05 && dy > 110 && dy > 2 * Math.abs(dx)) return leave();
    if (!overview && whole && Math.abs(dx) >= 50 && Math.abs(dx) >= Math.abs(dy)) {
      const at = middle(to), nearest = all.reduce((best, s, i) => Math.abs(centerOf(s.box).x - at.x) < Math.abs(centerOf(all[best].box).x - at.x) ? i : best, step);
      const next = dx < 0 ? Math.max(nearest, step + 1) : Math.min(nearest, step - 1);
      if (all[next]) return go(next, 450);
    }
    resume();
  };
  const clickScene = (e: { clientX: number; clientY: number; detail: number }, id?: string) => {
    const all = findScenes(nodesRef.current), at = point(e);
    const to = id ? all.findIndex(s => s.ids.has(id)) : overview ? all.reduce((best, s, i) => Math.abs(centerOf(s.box).x - at.x) < Math.abs(centerOf(all[best].box).x - at.x) ? i : best, 0) : step;
    if (overview || to !== step) return go(to);
    if (step < all.length - 1) return move(1);
    // Nothing comes after the last scene, so a click leaves the view alone, except to finish a trip that the press stopped.
    if (all.length > 1 || nodesRef.current.length < 2) return resume();
    // With everything in a single scene, clicking shows one element up close and clicking again goes back.
    if (moved.current || e.detail > 1) return resume();
    const node = id && closeUp.current !== id ? nodesRef.current.find(n => n.id === id) : undefined;
    if (node) { closeUp.current = node.id; fly(boxOf(node), duration, CLOSE_UP); } else if (closeUp.current) go(step); else resume();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const command = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
      // Zooms the slide and not the page, which would bring the scene back to its place.
      if (presenting && !e.altKey && ['+', '=', '-', '_'].includes(e.key)) {
        e.preventDefault(); if (flight.current && performance.now() < flight.current.until) return;
        flight.current = null; moved.current = true; void (e.key === '+' || e.key === '=' ? flow.zoomIn : flow.zoomOut)({ duration: duration / 4 }); return;
      }
      if (command) {
        if (letter === 's') { e.preventDefault(); void flushRef.current(); }
        else if (letter === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
        else if (!presenting && letter === 'd') { e.preventDefault(); duplicate(); }
        else if (!presenting && letter === 'a') { e.preventDefault(); apply(nodesRef.current.map(n => ({ ...n, selected: true }))); }
        return;
      }
      if (e.altKey) return;
      const button = e.target instanceof Element && !!e.target.closest('button') && (e.key === 'Enter' || e.key === ' ');
      if (e.key === 'Escape') {
        if (drawing) toggleDrawing();
        else if (presenting) leave();
        else if (blank) go(scenes.length - 1);
        else if (selection.length) apply(nodesRef.current.map(n => ({ ...n, selected: false })));
        else setEditingFullscreen(false);
        setEditing(null); return;
      }
      if (button) return;
      if (letter === 'p') { toggleDrawing(); return; }
      if (letter === '0') { if (overview) go(Math.max(0, step)); else seeAll(); return; }
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); go(e.key === 'Home' ? 0 : scenes.length - 1); return; }
      const forward = ['PageDown', 'ArrowRight', 'ArrowDown'].includes(e.key), back = ['PageUp', 'ArrowLeft', 'ArrowUp'].includes(e.key);
      if (presenting) { if (forward || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); move(1); } else if (back || e.key === 'Backspace') { e.preventDefault(); move(-1); } return; }
      if (selection.length && e.key.startsWith('Arrow')) {
        e.preventDefault(); if (!e.repeat) checkpoint();
        const by = (e.shiftKey ? 40 : 4) * (forward ? 1 : -1), axis = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 'x' : 'y';
        apply(nodesRef.current.map(n => n.selected ? { ...n, position: { ...n.position, [axis]: n.position[axis] + by } } : n));
      } else if (forward || back) { e.preventDefault(); move(forward ? 1 : -1); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
      else if (e.key === 'Enter' && selection.length === 1 && selection[0].data.kind === 'text') { e.preventDefault(); checkpoint(); setEditing(selection[0].id); }
      else if (letter === 't') { e.preventDefault(); addText(); }
      else if (letter === 'v') setTool('select');
      else if (letter === 'h') setTool('hand');
      else if (letter === 'n') newScene();
      else if (e.key === ' ') e.preventDefault();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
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
      if (copied) { try { insert(copies(JSON.parse(copied))); } catch { toast.error('Não foi possível colar.'); } }
      else if (files.length) void upload(files);
      else insert([textNode(text.slice(0, 5000), text.length > 120 ? 44 : 88)]);
    };
    window.addEventListener('copy', copy); window.addEventListener('cut', copy); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('copy', copy); window.removeEventListener('cut', copy); window.removeEventListener('paste', paste); };
  });

  // --- Pointer
  const point = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  /** Close to the center line of the scenes counts as on it. */
  const onLine = (p: Point): Point => { const line = lineAt(findScenes(nodesRef.current), p.y)[0], y = line ? centerOf(line.box).y : p.y; return Math.abs(y - p.y) < 40 / flow.getZoom() ? { x: p.x, y } : p; };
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
  const toggleDrawing = () => { sketch.current = null; if (!drawing) deselect(); setTool(t => t === 'pencil' ? (presenting ? 'hand' : 'select') : 'pencil'); };
  const onNodesChange = useCallback((changes: NodeChange<SlideNodeType>[]) => {
    if (changes.some(c => c.type === 'position' || c.type === 'dimensions')) repaint();
    const moves = changes.flatMap(c => c.type === 'position' && c.position && c.dragging !== undefined ? [c] : []);
    if (moves.length) {
      const items = nodesRef.current, ids = new Map(moves.map(m => [m.id, m.position!]));
      const box = boundsOf(items.filter(n => ids.has(n.id)).map(n => ({ ...boxOf(n), ...ids.get(n.id)! })));
      if (box) {
        const { x, y, zoom } = flow.getViewport(), size = screen(), seen = { x: -x / zoom, y: -y / zoom, width: size.width / zoom, height: size.height / zoom };
        const others = items.filter(n => !ids.has(n.id));
        const visible = others.map(boxOf).filter(b => b.x < seen.x + seen.width && b.x + b.width > seen.x && b.y < seen.y + seen.height && b.y + b.height > seen.y);
        const lines = findScenes(others).map(s => ({ x: s.box.x, width: s.box.width, y: centerOf(s.box).y, height: 0 }));
        const snapped = snapBox(box, [...visible, ...lines], 7 / zoom);
        moves.forEach(m => { m.position = { x: m.position!.x + snapped.delta.x, y: m.position!.y + snapped.delta.y }; });
        setGuides(moves[0].dragging ? snapped.guides : []);
      }
    }
    setNodes(ns => applyNodeChanges(changes, ns));
  }, [flow]);

  const editor = <div className={`slides-editor ${fullscreen ? 'is-fullscreen' : ''} ${presenting ? 'is-presenting' : ''} ${presenting && idle && !drawing ? 'is-idle' : ''}`} data-testid="slides-editor">
    {!presenting && <header className="slides-header">
      <IconButton label="Voltar aos slides" disabled={uploading} onClick={async () => { if (await flush()) onBack(); }}><ArrowLeft /></IconButton>
      <input aria-label="Título da apresentação" maxLength={140} value={title} onChange={e => setTitle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none" />
      <span role="status" className="slides-save-status text-xs text-muted-foreground">{uploading ? 'Enviando arquivo…' : status}</span>
      <IconButton label="Salvar agora" onClick={() => void flush()}><Save /></IconButton>
      <IconButton label="Desfazer" disabled={!history.current.length} onClick={undo}><Undo2 /></IconButton>
      <IconButton label="Refazer" disabled={!future.current.length} onClick={redo}><Redo2 /></IconButton>
      <IconButton label={editingFullscreen ? 'Sair da edição em tela cheia' : 'Editar em tela cheia'} onClick={() => setEditingFullscreen(v => !v)}>{editingFullscreen ? <Minimize2 /> : <Maximize2 />}</IconButton>
      <button type="button" className="slides-present silver-button" disabled={!nodes.length} onClick={present}><Play />Apresentar</button>
    </header>}
    {!presenting && <div className="slides-quickbar" role="toolbar" aria-label="Adicionar ao slide">
      <IconButton label="Selecionar e mover objetos (V)" active={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 /></IconButton>
      <IconButton label="Mover painel (H)" active={tool === 'hand'} onClick={() => setTool('hand')}><Hand /></IconButton>
      <span className="slides-toolbar-divider" aria-hidden="true" />
      <button type="button" title="Texto (T)" onClick={() => addText()}><Type />Texto</button>
      <button type="button" disabled={uploading} onClick={() => imageInput.current?.click()}><ImagePlus />Imagem</button>
      <button type="button" disabled={uploading} onClick={() => videoInput.current?.click()}><Video />Vídeo</button>
      <EmojiPicker icon={<Smile />} onPick={emoji => insert([create({ kind: 'emoji', emoji }, 300, 300)])} />
      <button type="button" title="Desenhar (P)" aria-pressed={tool === 'pencil'} onClick={toggleDrawing}><Pencil />Desenhar</button>
      <LogoPicker icon={<Shapes />} onPick={(icon, name) => insert([create({ kind: 'logo', icon, name }, 220, 220)])} />
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-tool ml-auto" title="Mais opções" aria-label="Mais opções"><MoreHorizontal /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => { setLink(''); setLinkKind('image'); }}><Link2 />Imagem ou vídeo por link</DropdownMenuItem>
          <DropdownMenuItem disabled={scenes.length < 2} onSelect={() => { change(lineUpScenes); seeAll(); }}><GalleryHorizontal />Colocar todas as cenas em linha</DropdownMenuItem>
          <DropdownMenuItem disabled={!nodes.length} onSelect={() => apply(nodesRef.current.map(n => ({ ...n, selected: true })))}><Scan />Selecionar tudo</DropdownMenuItem>
          <DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setHelp(true)}><HelpCircle />Como usar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>}
    <div ref={stage} className={`slides-stage is-${tool}`} onDragOver={e => { if (!presenting) e.preventDefault(); }} onDrop={e => { if (!presenting) { e.preventDefault(); void upload(e.dataTransfer.files, onLine(point(e))); } }}
      onDoubleClick={e => { if (!presenting && tool === 'select' && e.target instanceof Element && e.target.classList.contains('react-flow__pane')) addText(point(e)); }}>
      <ReactFlow<SlideNodeType> nodes={nodes} edges={[]} nodeTypes={nodeTypes}
        defaultViewport={initial.data.viewport} minZoom={.02} maxZoom={5}
        onInit={openAt}
        onNodesChange={onNodesChange} onNodeDragStart={checkpoint} onSelectionDragStart={checkpoint}
        onMove={(_, v) => { view.current = v; repaint(); }}
        onMoveStart={(e, v) => { if (!e) return; swipe.current = v; if (!presenting) { focus.current = null; setOverview(false); } }}
        onMoveEnd={(e, v) => { view.current = v; setViewport(v); if (!e) return; if (presenting && swipe.current) settle(swipe.current, v, e); swipe.current = null; }}
        nodesDraggable={!presenting && tool === 'select'} nodesConnectable={false} disableKeyboardA11y multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        elementsSelectable={!presenting && tool === 'select'}
        panOnDrag={tool === 'hand' || presenting ? true : [1, 2]}
        selectionOnDrag={!presenting && tool === 'select'} panActivationKeyCode={presenting ? null : 'Space'}
        zoomOnScroll zoomOnPinch zoomOnDoubleClick={false} deleteKeyCode={null} paneClickDistance={4}
        onPaneClick={e => { setEditing(null); if (presenting) clickScene(e); }}
        onNodeClick={(e, n) => {
          if (presenting) { if (n.data.kind !== 'video') clickScene(e, n.id); else resume(); }
          // A plain click picks one element out of a group.
          else if (tool === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey && nodesRef.current.filter(i => i.selected).length > 1) apply(onlySelect(nodesRef.current, new Set([n.id])));
        }}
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
        {!presenting && (!nodes.length || blank) && <div className="slides-empty"><strong>{nodes.length ? 'Cena nova' : 'Uma tela. Todas as suas ideias.'}</strong><p>Escreva, cole uma imagem ou arraste um arquivo para cá.</p></div>}
        {presenting ? <span className="slides-scene-status sr-only" aria-live="polite">{overview ? `${scenes.length} cenas` : `${step + 1} / ${scenes.length}`}</span>
          : drawing ? <Panel position="top-center"><div className="slides-selection" role="toolbar" aria-label="Opções do desenho"><Colors label="Cor do lápis" value={penColor} onChange={setPenColor} /><Thickness value={penWidth} onChange={setPenWidth} /><button type="button" className="slides-textbutton" onClick={toggleDrawing}>Pronto</button></div></Panel>
          : selection.length > 0 && !editing && <Panel position="top-center"><SelectionBar selection={selection} patch={patch} setTextSize={setTextSize} checkpoint={checkpoint} caption={caption} arrange={arrange} layer={layer} duplicate={duplicate} remove={remove} /></Panel>}
        {presenting && corner && !idle && <Panel position="bottom-right"><div className="slides-mini" role="toolbar" aria-label="Apresentação">
          <span>{overview ? scenes.length : `${step + 1}/${scenes.length}`}</span>
          <button type="button" title="Lápis (P)" aria-label="Lápis" aria-pressed={drawing} onClick={toggleDrawing}><Pencil /></button>
          <button type="button" title="Sair (Esc)" aria-label="Sair da apresentação" onClick={leave}><X /></button>
        </div></Panel>}
        {!presenting && nodes.length > 0 && <Panel position="bottom-center"><div className="slides-scenes" role="toolbar" aria-label="Cenas">
          <IconButton label="Cena anterior" disabled={index === 0 && !overview} onClick={() => move(-1)}><ChevronLeft /></IconButton>
          <span className="slides-scene-count" aria-live="polite">{overview || index < 0 ? (blank ? 'Cena nova' : `${scenes.length} ${scenes.length === 1 ? 'cena' : 'cenas'}`) : `${index + 1} / ${scenes.length}`}</span>
          <IconButton label="Próxima cena" disabled={index === scenes.length - 1 && !overview} onClick={() => move(1)}><ChevronRight /></IconButton>
          <span className="slides-toolbar-divider" aria-hidden="true" />
          <button type="button" className="slides-textbutton" title="Nova cena (N)" onClick={newScene}><Plus />Nova cena</button>
          <button type="button" className="slides-textbutton" title="Ver tudo (0)" onClick={() => overview ? go(step) : seeAll()}><Scan />Ver tudo</button>
          <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-tool" title="Opções da cena" aria-label="Opções da cena" disabled={!active}><MoreHorizontal /></button></DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" sideOffset={10} className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
              <DropdownMenuItem disabled={index <= 0} onSelect={() => shiftScene(-1)}><MoveLeft />Mover cena para a esquerda</DropdownMenuItem>
              <DropdownMenuItem disabled={index === scenes.length - 1} onSelect={() => shiftScene(1)}><MoveRight />Mover cena para a direita</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { if (active) insert(copies(sceneNodes(active)), { after: active }); }}><Copy />Duplicar cena</DropdownMenuItem>
              <DropdownMenuSeparator /><DropdownMenuItem onSelect={removeScene}><Trash2 />Excluir cena</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div></Panel>}
      </ReactFlow>
    </div>
    <input hidden multiple ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={e => { void upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <input hidden multiple ref={videoInput} type="file" accept="video/mp4,video/webm,video/ogg,video/quicktime" onChange={e => { void upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <Dialog open={!!linkKind} onOpenChange={open => { if (!open) setLinkKind(null); }}><DialogContent><DialogHeader><DialogTitle>Imagem ou vídeo por link</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Use o endereço direto de uma imagem ou vídeo. Links de páginas do YouTube e Instagram não são arquivos de vídeo.</p><select className="rounded border border-border bg-secondary p-2" aria-label="Tipo de mídia" value={linkKind || 'image'} onChange={e => setLinkKind(e.target.value as 'image' | 'video')}><option value="image">Imagem</option><option value="video">Vídeo</option></select><input aria-label="Endereço da mídia" placeholder="https://…" className="rounded border border-border bg-secondary p-2" value={link} onChange={e => setLink(e.target.value)} /><button className="rounded bg-primary p-2 text-primary-foreground" onClick={() => { const url = safeMediaUrl(link); if (!url) return toast.error('Informe um endereço http ou https válido.'); void addMedia(linkKind!, url, 'Mídia por link', url); setLinkKind(null); }}>Adicionar</button></DialogContent></Dialog>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent><DialogHeader><DialogTitle>Como usar</DialogTitle></DialogHeader><ul className="list-disc space-y-2 pl-4 text-sm">
      <li>O painel é uma linha de cenas. O que está perto fica na mesma cena; o que está longe é outra.</li>
      <li>Clique em Texto, Imagem, Vídeo ou Emoji: o elemento entra ao lado do que já está na cena, alinhado.</li>
      <li>Você também pode colar (Ctrl+V) ou arrastar arquivos, e dar dois cliques no fundo para escrever ali.</li>
      <li>Em Desenhar, faça setas, círculos e rabiscos à mão, por cima de qualquer coisa. Aperte Esc quando terminar.</li>
      <li>Nova cena (N) abre um espaço vazio logo depois da cena atual.</li>
      <li>Ao apresentar: clique, use as setas do teclado ou arraste para o lado para mudar de cena. A tecla 0 mostra tudo, P liga o lápis e Esc sai. Nada aparece além do slide; leve o mouse ao canto de baixo, à direita, para ver o controle. No celular, arraste para baixo para sair.</li>
      <li>Zoom na apresentação: roda do mouse ou as teclas + e -. A tela fica onde você deixar; mude de cena para voltar ao normal.</li>
      <li>Vídeo na apresentação: clique nele para tocar ou pausar.</li>
      <li>Roda do mouse: zoom. Espaço + arrastar: mover a tela. Ctrl+Z desfaz. Tudo é salvo sozinho.</li>
    </ul></DialogContent></Dialog>
  </div>;
  void historyVersion; void viewport;
  return <SlideContext.Provider value={{
    mediaSize, presenting, editing, checkpoint,
    edit,
    patch: (id, text) => { const node = nodesRef.current.find(n => n.id === id); if (node) apply(reshape(nodesRef.current, node, { text })); },
    scaleText: (id, scale, fontSize) => setNodes(ns => ns.map(n => n.id === id ? { ...n, data: { ...n.data, fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(fontSize * scale * 10) / 10)) } } : n)),
    // After the panel has applied the new width, which would bring back the old height.
    widenText: (id, width) => queueMicrotask(() => setNodes(ns => ns.map(n => { if (n.id !== id) return n; const data = { ...n.data, autoWidth: false }, height = n.data.tight ? measureText(data, width)?.height : undefined; return { ...n, data, ...(height && { height, style: { ...n.style, height } }) }; }))),
  }}><div ref={placeholder} />{createPortal(editor, portalHost)}</SlideContext.Provider>;
}
// Keep one portal host stable so entering presentation never remounts the canvas or interrupts videos.

export function SlidesEditor(props: Props) { return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>; }
