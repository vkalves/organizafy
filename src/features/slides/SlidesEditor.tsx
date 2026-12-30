import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, Panel, ViewportPortal, applyNodeChanges, useKeyPress, useReactFlow, useStore, type CoordinateExtent, type NodeChange, type Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, Hand, HelpCircle, ImagePlus, Link2, Maximize2, Minimize2, MoreHorizontal, MousePointer2, Pencil, Play, Redo2, Save, Scan, Shapes, Smile, Type, Undo2, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { SlideContext } from './context';
import { arranged, arrange as arrangeIn, type Arrangement } from './layout';
import { mediaBox, mediaDimensions } from './media';
import { openData, type OpenData } from './open';
import { addScene, boundsOf, boxOf, cameraFor, centerOf, changedScene, contentsOf, duplicateScene, fill, framesOf, insideOf, isRow, joinNext, keepInside, moveScene, newScene, place, removeScene, resized as resizedText, sceneAt, separate, shift, touching, wholeScene, without, type Board, type Box } from './scenes';
import { Frames, SceneStrip } from './SceneStrip';
import { SlideNode } from './SlideNode';
import { Colors, EmojiPicker, IconButton, LogoPicker, MAX_FONT, SelectionBar, Thickness } from './SlideTools';
import { snapBox, type Guide } from './snap';
import { measureText } from './text';
import { cleanNodes, drawingNode, smoothPath, safeMediaUrl, fitMediaNode, type SlideData, type SlideItem, type Point, type SlideNode as SlideNodeType, type SlideRow } from './types';
import './slides.css';

const nodeTypes = { slide: SlideNode };
const COPY_TYPE = 'application/x-organizafy-slides';
const NEW_TEXT = 'Escreva sua ideia';
/** Around the scenes, while editing: darker than this is the scene. */
const AROUND = '#17171c';
const ANYWHERE: CoordinateExtent = [[-Infinity, -Infinity], [Infinity, Infinity]];
const typing = (target: EventTarget | null) => target instanceof Element && !!target.closest('input:not([type=range],[type=color]),textarea,select,[contenteditable=true],[role=dialog],[role=menu]');
const easing = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
type Tool = 'select' | 'hand' | 'pencil';
type Stage = { width: number; height: number };
/** What to look at, for the space there is. */
type Aim = (stage: Stage) => Point & { zoom: number };
type Snapshot = { title: string; data: SlideData };
/** Where something new goes. Without a point, counted from the middle of the scene, it finds its own place. */
type Place = { scene?: string; point?: Point; edit?: boolean };
type Props = { row: SlideRow; userId: string; onBack: () => void; onSave: (title: string, data: SlideData) => Promise<boolean>; onUpload: (file: File) => Promise<{ src: string; storagePath: string }> };
/** On a narrow editor, the options of the selection cover the top of the panel. */
const covered = (stage: Stage) => stage.width < 1200 ? 52 : 0;
/** The scenes that are presented. The empty ones are left out. */
const slidesOf = (board: Board) => contentsOf(board).flatMap((items, scene) => { const box = boundsOf(items.map(boxOf)); return box ? [{ scene, box, ids: new Set(items.map(n => n.id)) }] : []; });
const onlySelect = (items: SlideNodeType[], ids: Set<string>) => items.map(n => !!n.selected === ids.has(n.id) ? n : { ...n, selected: ids.has(n.id) });
/** Always the same function, doing what the last one given would do, so that nothing is drawn again because of it. */
function useStable<A extends unknown[]>(fn: (...args: A) => void) {
  const last = useRef(fn); last.current = fn;
  return useCallback((...args: A) => last.current(...args), []);
}
const copies = (items: SlideNodeType[]) => cleanNodes(items).map(n => ({ ...n, id: crypto.randomUUID() }));

function Canvas({ row, userId, onBack, onSave, onUpload }: Props) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [portalHost] = useState(() => document.createElement('div'));
  const cacheKey = `organizafyd:slides:${userId}:${row.id}`;
  /** What is saved, and the draft of something that could not be saved, if there is one. */
  const [{ cloud, initial }] = useState((): Record<'cloud' | 'initial', { title: string; data: OpenData }> => {
    const cloud = { title: row.title, data: openData(row.data) };
    try { const draft = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (draft?.data?.kind === 'slides' && Array.isArray(draft.data.nodes) && draft.at > Date.parse(row.updated_at)) return { cloud, initial: { title: draft.title, data: openData(draft.data) } }; } catch { /* Cloud copy remains available. */ }
    return { cloud, initial: cloud };
  });
  const [title, setTitle] = useState(initial.title);
  const [board, setBoard] = useState<Board>(() => ({ nodes: initial.data.nodes, scenes: initial.data.scenes }));
  /** The scene being edited. Whatever is added goes to it. */
  const [current, setCurrent] = useState(() => (initial.data.scenes.find(s => s.id === initial.data.last) ?? initial.data.scenes[0]).id);
  const [tool, setTool] = useState<Tool>('select');
  const [presenting, setPresenting] = useState(false);
  const [step, setStep] = useState(0);
  const [overview, setOverview] = useState(false);
  /** While presenting, someone moved the view by hand and sees whatever is around. */
  const [wandering, setWandering] = useState(false);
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
  const [dropAt, setDropAt] = useState<number | null>(null);
  /** The number of the scene that was just deleted, to offer it back. */
  const [deleted, setDeleted] = useState<{ scene: number } | null>(null);
  const [status, setStatus] = useState('Salvo');
  /** Which file is being sent, while there is one. */
  const [uploading, setUploading] = useState('');
  const [linkKind, setLinkKind] = useState<'image' | 'video' | null>(null);
  const [link, setLink] = useState('');
  const [help, setHelp] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const history = useRef<Board[]>([]);
  const future = useRef<Board[]>([]);
  // What is on screen follows these two, which already have the last change when the next one starts.
  const boardRef = useRef(board), currentRef = useRef(current);
  const editingRef = useRef(editing); editingRef.current = editing;
  const view = useRef<Viewport>(initial.data.viewport ?? { x: 0, y: 0, zoom: .5 });
  const stage = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const flow = useReactFlow<SlideNodeType>();
  const callbacks = useRef({ onSave, onUpload }); callbacks.current = { onSave, onUpload };
  const { nodes, scenes } = board;
  // Looking around is not a change: the place goes along with the next real one.
  const content = (data: SlideData, { nodes: items, scenes: all }: Board): SlideData => ({ ...data, kind: 'slides', version: 1, nodes: cleanNodes(items), scenes: all, last: undefined, viewport: undefined });
  const serialized = JSON.stringify({ title, data: content(initial.data, board) });
  const latest = useRef(serialized); latest.current = serialized;
  const saved = useRef<string>(); saved.current ??= JSON.stringify({ title: cloud.title, data: content(cloud.data, cloud.data) });
  const pending = useRef<Promise<boolean> | null>(null);
  const selection = nodes.filter(n => n.selected);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches, duration = calm ? 0 : 650;

  const frames = useMemo(() => framesOf(scenes), [scenes]);
  const contents = useMemo(() => contentsOf(board), [board]);
  const slides = useMemo(() => slidesOf(board), [board]);
  const index = Math.max(0, scenes.findIndex(s => s.id === current));
  const update = (next: Board) => { boardRef.current = next; setBoard(next); };
  const setItems = (fn: (items: SlideNodeType[]) => SlideNodeType[]) => update({ ...boardRef.current, nodes: fn(boardRef.current.nodes) });
  const choose = (id: string) => { currentRef.current = id; setCurrent(id); };
  /** The position of the current scene, even right after a change. */
  const at = () => Math.max(0, boardRef.current.scenes.findIndex(s => s.id === currentRef.current));
  const deselect = () => { setEditing(null); if (boardRef.current.nodes.some(n => n.selected)) setItems(items => onlySelect(items, new Set())); };

  // --- Camera
  const screen = (): Stage => { const r = stage.current?.getBoundingClientRect(); return { width: r?.width || 1000, height: r?.height || 600 }; };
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
  /** What is being looked at, which stays in sight when the space changes. Nothing after someone moves the panel by hand. */
  const aim = useRef<Aim | null>(null);
  /** While the camera is on its way: when it arrives. A press of the mouse stops it halfway. */
  const flight = useRef<{ aim: Aim; until: number } | null>(null);
  /** The element shown up close in a presentation with a single scene. */
  const closeUp = useRef<string | null>(null);
  const fly = (to: Aim, ms = duration) => {
    const size = screen(), { x, y, zoom } = to(size), next = { x: size.width / 2 - x * zoom, y: size.height / 2 - y * zoom, zoom }, trip = ms ? { aim: to, until: performance.now() + ms } : null;
    const arrived = () => Math.abs(view.current.zoom / zoom - 1) < .001 && Math.abs(view.current.x - next.x) < .5 && Math.abs(view.current.y - next.y) < .5;
    aim.current = to; flight.current = null;
    if (arrived()) return;
    flight.current = trip;
    if (trip) setTimeout(() => { if (flight.current === trip && arrived()) flight.current = null; }, ms + 60);
    void flow.setViewport(next, { duration: ms, ease: easing, interpolate: 'linear' });
  };
  const resume = () => { if (flight.current) fly(flight.current.aim, 300); };
  /** The whole screen of the scene being edited. */
  const look = (ms = 260) => { setOverview(false); fly(size => wholeScene(framesOf(boardRef.current.scenes)[at()], size, covered(size)), calm ? 0 : ms); };
  const seeAll = () => { deselect(); setOverview(true); fly(size => cameraFor(boundsOf(presenting ? slidesOf(boardRef.current).map(s => s.box) : framesOf(boardRef.current.scenes))!, size), presenting ? duration : calm ? 0 : 350); };
  /** Change the scenes while the current one stays still on screen, wherever it is now on the line. */
  const hold = (fn: () => void) => {
    const middle = () => centerOf(framesOf(boardRef.current.scenes)[at()]).x, before = middle();
    fn();
    const by = (middle() - before) * view.current.zoom;
    if (by) void flow.setViewport({ ...view.current, x: view.current.x - by });
  };
  /** Go to a scene to edit it. */
  const go = (to: number) => {
    const all = boardRef.current.scenes;
    choose(all[Math.max(0, Math.min(all.length - 1, to))].id);
    deselect(); setTool(t => t === 'hand' ? 'select' : t); look();
  };
  /** The part of the line that is in sight. */
  const seen = () => { const size = screen(), v = view.current; return { x: -v.x / v.zoom, y: -v.y / v.zoom, width: size.width / v.zoom, height: size.height / v.zoom }; };
  const share = (frame: Box, area = seen()) => (Math.min(area.x + area.width, frame.x + frame.width) - Math.max(area.x, frame.x)) / Math.min(area.width, frame.width);
  /** After someone moves the panel by hand, the scene being edited is one that can be seen. */
  const follow = () => {
    const all = framesOf(boardRef.current.scenes);
    if (share(all[at()]) >= .15) return;
    deselect(); choose(all[sceneAt(all, centerOf(seen()).x)].id);
  };

  // --- Changes
  const snapshot = (): Board => ({ nodes: cleanNodes(boardRef.current.nodes), scenes: boardRef.current.scenes });
  const checkpoint = () => { setDeleted(null); history.current = [...history.current.slice(-59), snapshot()]; future.current = []; setHistoryVersion(v => v + 1); };
  const change = (fn: (b: Board) => Board) => { fresh.current = null; checkpoint(); hold(() => update(fn(boardRef.current))); };
  /** A text being written for the first time in a scene where everything is in a row: it finds its place again as it grows. */
  const fresh = useRef<{ id: string; before: Board } | null>(null);
  /** Strokes that are being drawn together, such as the line and the tip of an arrow. */
  const sketch = useRef<{ id: string; strokes: Point[][]; color: string; width: number } | null>(null);
  const travel = (from: typeof history, to: typeof history) => {
    const now = snapshot(), was = at(); let next = from.current.pop();
    // Steps where nothing changed in the end are not worth a click.
    while (next && JSON.stringify(next) === JSON.stringify(now)) next = from.current.pop();
    setHistoryVersion(v => v + 1); setDeleted(null);
    if (!next) return;
    sketch.current = null; fresh.current = null; to.current.push(now); setEditing(null);
    const changed = changedScene(now, next), stays = next.scenes.some(s => s.id === currentRef.current);
    // Without a scene that had just been created, it goes back to the one it came from.
    const beside = Math.max(0, Math.min(to === future ? was - 1 : was, next.scenes.length - 1));
    hold(() => { update(next!); if (!stays) choose(next!.scenes[beside].id); });
    if (presenting) { if (aim.current) show(step); return; }
    // What was undone has to be seen.
    if (changed >= 0) choose(next.scenes[changed].id);
    if (aim.current || changed >= 0 && changed !== was) look();
  };
  const undo = () => travel(history, future), redo = () => travel(future, history);
  const mediaSize = (id: string, src: string | undefined, width: number, height: number) => {
    const fit = (old: Board) => {
      let changed = false;
      const next = old.nodes.map(node => {
        const fitted = node.id === id && node.data.src === src ? fitMediaNode(node, width, height) : node;
        if (fitted !== node) changed = true;
        return fitted;
      });
      return changed ? { ...old, nodes: next } : old;
    };
    const next = fit(boardRef.current);
    if (next !== boardRef.current) update(next);
    // Loading dimensions is not an editing action. Keep undo/redo frames consistent.
    history.current = history.current.map(fit);
    future.current = future.current.map(fit);
    if (fresh.current) fresh.current.before = fit(fresh.current.before);
  };
  /** Change what affects the size of a text, and the size with it. */
  const reshape = (items: SlideNodeType[], node: SlideNodeType, data: Partial<SlideItem>) => {
    const next = { ...node, data: { ...node.data, ...data } };
    const size = next.data.kind === 'text' && next.data.tight ? measureText(next.data, next.data.autoWidth ? undefined : boxOf(node).width) : null;
    if (!size) return items.map(n => n.id === node.id ? next : n);
    const all = framesOf(boardRef.current.scenes), scene = sceneAt(all, centerOf(boxOf(node)).x);
    const grown = resizedText(next, size, items.filter(n => n.id !== node.id && sceneAt(all, centerOf(boxOf(n)).x) === scene).map(boxOf)), [fix] = keepInside([boxOf(grown)], [all[scene]]);
    return items.map(n => n.id === node.id ? shift(grown, fix.x, fix.y) : n);
  };
  const updateSelected = (items: SlideNodeType[], data: Partial<SlideItem>) => items.filter(n => n.selected).reduce((all, chosen) => reshape(all, all.find(n => n.id === chosen.id)!, data), items);
  const patch = (data: Partial<SlideItem>) => { checkpoint(); setItems(items => updateSelected(items, data)); };
  const setTextSize = (value: number, record = true) => {
    if (record) checkpoint();
    setItems(items => updateSelected(items, { fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(value))) }));
  };
  /** Bring an element that grew back to the screen of its scene. When the scene has to grow for that, it does. */
  const tuck = (id: string, grow = false) => {
    const node = boardRef.current.nodes.find(n => n.id === id), scene = at(), frame = framesOf(boardRef.current.scenes)[scene];
    if (!node) return;
    const [fix] = keepInside([boxOf(node)], [frame]), placed = shift(node, fix.x, fix.y), { height } = boxOf(node);
    if (placed !== node) setItems(items => items.map(n => n.id === id ? placed : n));
    if (grow && height > frame.height) { hold(() => update(fill(boardRef.current, scene, insideOf(boardRef.current, scene), [shift(placed, -centerOf(frame).x)]))); if (aim.current) look(); }
  };
  /** Go back to the whole scene, unless someone moved the panel by hand and can still see these elements. */
  const reveal = (ids: Set<string>) => {
    const box = boundsOf(boardRef.current.nodes.filter(n => ids.has(n.id)).map(boxOf)), area = seen(), size = screen();
    const visible = box && box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height;
    if (aim.current || !visible || view.current.zoom < wholeScene(framesOf(boardRef.current.scenes)[at()], size).zoom * .6) look();
  };

  /** Add elements together, keeping their arrangement. */
  const insert = (items: SlideNodeType[], { scene, point, edit: write = false }: Place = {}) => {
    if (!items.length) return;
    const old = boardRef.current, here = at(), asked = old.scenes.findIndex(s => s.id === scene), to = asked < 0 ? here : asked, ids = new Set(items.map(n => n.id));
    // Something that took long to arrive does not take anyone away from what they are doing now.
    const quiet = to !== here || !!editingRef.current;
    let next: Board;
    if (point) {
      const frame = framesOf(old.scenes)[to], middle = centerOf(boundsOf(items.map(boxOf))!), moved = items.map(n => shift(n, centerOf(frame).x + point.x - middle.x, point.y - middle.y)), fix = keepInside(moved.map(boxOf), [frame]);
      next = { ...old, nodes: [...old.nodes, ...moved.map((n, i) => shift(n, fix[i].x, fix[i].y))] };
    } else next = place(old, to, items);
    change(() => quiet ? next : { ...next, nodes: onlySelect(next.nodes, ids) });
    if (quiet) { if (aim.current && !overview) look(); return; }
    setTool('select'); setEditing(write ? items[0].id : null); reveal(ids);
  };
  const create = (data: Partial<SlideItem> & Pick<SlideItem, 'kind'>, width: number, height: number): SlideNodeType => ({ id: crypto.randomUUID(), type: 'slide', position: { x: 0, y: 0 }, width, height, style: { width, height }, data: { color: '#ffffff', background: 'transparent', fontSize: 24, ...data } });
  const textNode = (text = NEW_TEXT, fontSize = 88) => {
    const data = { kind: 'text', text, fontSize, bold: true, tight: true, autoWidth: true, align: 'center', color: '#ffffff', background: 'transparent' } as const;
    const size = measureText(data) ?? { width: 620, height: 100 };
    return create(data, size.width, size.height);
  };
  const addText = (to: Place = {}) => {
    const node = textNode(), before = boardRef.current;
    insert([node], { ...to, edit: true });
    fresh.current = !to.point && isRow(boardRef.current, at()) ? { id: node.id, before } : null;
  };
  const write = (id: string, text: string) => {
    const node = boardRef.current.nodes.find(n => n.id === id);
    if (!node) return;
    if (fresh.current?.id !== id) return setItems(items => reshape(items, node, { text }));
    const data = { ...node.data, text }, size = measureText(data) ?? boxOf(node), { width, height } = size;
    const next = place(fresh.current.before, at(), [{ ...node, data, width, height, style: { width, height } }], true);
    hold(() => update({ ...next, nodes: onlySelect(next.nodes, new Set([id])) }));
    if (aim.current) look(120);
  };
  const edit = (id: string | null) => {
    const was = editingRef.current; editingRef.current = id; setEditing(id);
    if (id) { setTool('select'); return; }
    const empty = was && boardRef.current.nodes.find(n => n.id === was && !n.data.text?.trim());
    // A text without words cannot be seen, and would only get in the way.
    if (empty && fresh.current?.id === was) { history.current.pop(); const { before } = fresh.current; hold(() => update({ ...before, nodes: onlySelect(before.nodes, new Set()) })); setHistoryVersion(v => v + 1); if (aim.current) look(); }
    else if (empty) setItems(items => items.filter(n => n.id !== was));
    else if (was) tuck(was, true);
    fresh.current = null;
  };
  const caption = () => {
    const target = boardRef.current.nodes.find(n => n.selected);
    if (!target) return;
    const text = textNode('Título', 64), size = boxOf(text), scene = at();
    change(b => {
      const inside = insideOf(b, scene), box = boxOf(inside.find(n => n.id === target.id)!), others = inside.filter(n => n.id !== target.id).map(boxOf), x = box.x + (box.width - size.width) / 2;
      let y = box.y - size.height - 36;
      // Above the titles that are already there.
      for (const other of others.sort((a, b) => b.y - a.y)) if (touching({ ...size, x, y }, other)) y = other.y - size.height - 36;
      // Close to the top of the screen, what gets the title goes down a little if nothing is in the way. Otherwise the scene grows.
      const edge = framesOf(b.scenes)[scene].height / 2 - 30, down = Math.max(0, -edge - y), lower = { ...box, y: box.y + down };
      const by = lower.y + lower.height <= edge && !others.some(o => touching(lower, o) && !touching(box, o)) ? down : 0;
      const title = { ...text, position: { x, y: y + by } }, next = fill(b, scene, [...inside.map(n => n.id === target.id ? shift(n, 0, by) : n), title], [title]);
      return { ...next, nodes: onlySelect(next.nodes, new Set([text.id])) };
    });
    setEditing(text.id); reveal(new Set([text.id]));
  };
  const mediaNode = async (kind: 'image' | 'video', src: string, name: string, source: File | string, storagePath?: string) => {
    const { data, ...box } = mediaBox(await mediaDimensions(kind, source));
    return create({ kind, src, storagePath, name, ...data }, box.width, box.height);
  };
  /** One after the other, so that something added while a file is on its way waits for its turn. */
  const queue = useRef(Promise.resolve());
  const upload = (files: FileList | File[], to: Place = {}) => {
    // A file takes a while to arrive, and it goes to the scene where it was added.
    const list = Array.from(files), scene = to.scene ?? currentRef.current;
    if (list.length) queue.current = queue.current.then(() => send(list, { ...to, scene }));
  };
  const send = async (list: File[], to: Place) => {
    const added: SlideNodeType[] = [];
    try {
      for (const [i, file] of list.entries()) {
        setUploading(list.length > 1 ? `Enviando ${i + 1} de ${list.length}…` : 'Enviando arquivo…');
        if (!/^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|ogg|quicktime))$/.test(file.type)) { toast.error(`Formato não aceito: ${file.name}`); continue; }
        if (file.size > 50 * 1024 * 1024) { toast.error(`${file.name}: o limite é 50 MB por arquivo.`); continue; }
        try { const media = await callbacks.current.onUpload(file); added.push(await mediaNode(file.type.startsWith('image/') ? 'image' : 'video', media.src, file.name, file, media.storagePath)); }
        catch (error) { const detail = error instanceof Error ? error.message : (error && typeof error === "object" && "message" in error ? String(error.message) : "Tente novamente."); toast.error(`Não foi possível enviar ${file.name}: ${detail}`); }
      }
      // All of them together, so that what is on screen moves only once.
      if (mounted.current) insert(arranged(added, added.length > 3 ? 'grid' : 'row'), to);
    } finally { if (mounted.current) setUploading(''); }
  };
  const remove = () => { const ids = new Set(boardRef.current.nodes.filter(n => n.selected).map(n => n.id)); if (!ids.size) return; change(b => without(b, ids)); setEditing(null); if (aim.current && !overview) look(); };
  const duplicate = () => insert(copies(boardRef.current.nodes.filter(n => n.selected)));
  const layer = (to: 'front' | 'back') => change(b => ({ ...b, nodes: b.nodes.map(n => n.selected ? { ...n, zIndex: to === 'front' ? Math.max(0, ...b.nodes.map(i => i.zIndex || 0)) + 1 : Math.min(0, ...b.nodes.map(i => i.zIndex || 0)) - 1 } : n) }));
  const arrange = (mode: Arrangement | 'separate') => {
    const ids = new Set(boardRef.current.nodes.filter(n => n.selected).map(n => n.id));
    change(b => mode === 'separate' ? separate(b, ids) : arrangeIn(b, ids, mode));
    if (mode === 'separate') deselect();
    if (aim.current || mode === 'separate') look();
  };
  /** After a change in the order or in the number of scenes, all of them or the current one are in sight. */
  const settled = () => { setEditing(null); if (overview) seeAll(); else look(); };
  const sceneActions = {
    go, seeAll: () => overview ? look() : seeAll(),
    add: (after: number) => { const scene = newScene(); change(b => addScene(b, after + 1, scene)); go(after + 1); },
    reorder: (from: number, to: number) => { const { id } = boardRef.current.scenes[from]; deselect(); change(b => moveScene(b, from, to)); choose(id); settled(); },
    duplicate: (i: number) => { change(b => duplicateScene(b, i)); go(i + 1); },
    join: (i: number) => { deselect(); change(b => joinNext(b, i)); choose(boardRef.current.scenes[i].id); settled(); },
    remove: (i: number) => {
      const here = at(), full = contentsOf(boardRef.current)[i].length > 0;
      deselect();
      change(b => { const next = removeScene(b, i); if (here === i) choose(next.scenes[Math.min(i, next.scenes.length - 1)].id); return next; });
      settled();
      if (full) setDeleted({ scene: i + 1 });
    },
  };

  // --- Saving
  async function flush(): Promise<boolean> {
    if (pending.current) return pending.current;
    const run = async () => {
      while (saved.current !== latest.current) {
        const value = latest.current;
        const next: Snapshot = JSON.parse(value);
        next.data.viewport = view.current; next.data.last = currentRef.current;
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
    setStatus('Salvando…');
    try { const draft: Snapshot = JSON.parse(serialized); draft.data.viewport = view.current; draft.data.last = currentRef.current; localStorage.setItem(cacheKey, JSON.stringify({ ...draft, at: Date.now() })); } catch { /* beforeunload still guards cloud failures. */ }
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
    if (!deleted) return;
    const timer = window.setTimeout(() => setDeleted(null), 7000);
    return () => clearTimeout(timer);
  }, [deleted]);
  useEffect(() => {
    if (!fullscreen) return;
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, [fullscreen]);

  // --- Presenting
  /** Show a scene to the audience. */
  const show = (to: number, ms = duration) => {
    const last = slidesOf(boardRef.current).length - 1, next = Math.max(0, Math.min(last, to));
    if (last < 0) return;
    setStep(next); setOverview(false); setWandering(false); closeUp.current = null;
    fly(size => cameraFor(slidesOf(boardRef.current)[next].box, size), ms);
  };
  const present = () => {
    deselect(); setTool('hand'); setPresenting(true); setStep(0); setOverview(false);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    requestAnimationFrame(() => show(0, 0));
  };
  const leave = () => {
    // Back to editing the scene that was being shown.
    const slide = slides[step]; if (slide) choose(boardRef.current.scenes[slide.scene].id);
    setPresenting(false); setTool('select'); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    look(0);
  };
  const leaveRef = useRef(leave); leaveRef.current = leave;
  useEffect(() => {
    // Zooming waits for the camera to arrive, instead of stopping it between two scenes.
    const wait = (e: WheelEvent) => { if (flight.current && performance.now() < flight.current.until) { e.preventDefault(); e.stopPropagation(); } };
    const area = stage.current; area?.addEventListener('wheel', wait, { capture: true, passive: false });
    return () => area?.removeEventListener('wheel', wait, { capture: true });
  }, []);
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
    setIdle(true); setCorner(false); document.body.classList.add('slides-presenting');
    document.addEventListener('fullscreenchange', screenChange); window.addEventListener('pointermove', awake);
    return () => { clearTimeout(timer); setIdle(false); document.body.classList.remove('slides-presenting'); document.removeEventListener('fullscreenchange', screenChange); window.removeEventListener('pointermove', awake); };
  }, [presenting]);
  // The same set while the elements are the same, even if they move.
  const hereIds = (presenting ? [...slides[step]?.ids ?? []] : contents[index].map(n => n.id)).join('\n'), here = useMemo(() => new Set(hereIds.split('\n')), [hereIds]), hereRef = useRef(here); hereRef.current = here;
  useEffect(() => {
    // Only a change of scene stops a video, not an edit.
    stage.current?.querySelectorAll('video').forEach(video => { if (!hereRef.current.has(video.closest('.react-flow__node')?.getAttribute('data-id') ?? '')) video.pause(); });
  }, [presenting, step, current]);
  // Keep the same thing in sight when the space available changes.
  const resized = useRef((_size: Stage, _old: Stage) => {});
  resized.current = (size, old) => {
    if (aim.current) return fly(aim.current, 0);
    const v = view.current, scale = (s: Stage) => Math.min(s.width / 1920, s.height / 1080), zoom = Math.min(5, Math.max(.005, v.zoom * scale(size) / scale(old)));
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
  const swipe = useRef<{ from: Viewport; aim: Aim | null } | null>(null);
  /** After a gesture while presenting. Only a drag to the side of a whole scene changes the scene; anything else stays as it was left. */
  const settle = (from: Viewport, to: Viewport, e: Event) => {
    const slide = slides[step], dx = to.x - from.x, dy = to.y - from.y;
    if (!slide || (from.zoom !== to.zoom && (e.type === 'wheel' || !flight.current))) { flight.current = null; return; }
    // On the way to a scene the zoom is still changing, but it counts as being there.
    const closer = to.zoom / cameraFor(slide.box, screen()).zoom, whole = flight.current ? !closeUp.current : closer < 1.005 && closer > .9;
    // There is no button to leave, and a phone has no Esc key: a finger dragged down leaves.
    if ('changedTouches' in e && closer < 1.05 && dy > 110 && dy > 2 * Math.abs(dx)) return leave();
    if (!overview && whole && Math.abs(dx) >= 50 && Math.abs(dx) >= Math.abs(dy)) {
      const { x } = centerOf(seen()), nearest = slides.reduce((best, s, i) => Math.abs(centerOf(s.box).x - x) < Math.abs(centerOf(slides[best].box).x - x) ? i : best, step);
      const next = dx < 0 ? Math.max(nearest, step + 1) : Math.min(nearest, step - 1);
      if (slides[next]) return show(next, 450);
    }
    resume();
  };
  const clickScene = (e: { clientX: number; clientY: number; detail: number }, id?: string) => {
    const { x } = point(e), nearest = () => slides.reduce((best, s, i) => Math.abs(centerOf(s.box).x - x) < Math.abs(centerOf(slides[best].box).x - x) ? i : best, 0);
    const to = id && !shown?.has(id) ? shown ? step : slides.findIndex(s => s.ids.has(id)) : overview ? nearest() : step;
    if (overview || to !== step) return show(to);
    if (step < slides.length - 1) return show(step + 1);
    // Nothing comes after the last scene, so a click leaves the view alone, except to finish a trip that the press stopped.
    if (slides.length > 1 || nodes.length < 2) return resume();
    // With everything in a single scene, clicking shows one element up close and clicking again goes back.
    if (!aim.current || e.detail > 1) return resume();
    const node = id && closeUp.current !== id ? nodes.find(n => n.id === id) : undefined;
    if (node) { closeUp.current = node.id; fly(size => cameraFor(boxOf(node), size)); } else if (closeUp.current) show(step); else resume();
  };

  // --- Keyboard and clipboard
  const drawing = tool === 'pencil';
  const toggleDrawing = () => { sketch.current = null; if (!drawing) deselect(); setTool(t => t === 'pencil' ? (presenting ? 'hand' : 'select') : 'pencil'); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const command = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
      // Zooms the slide and not the page, which would bring the scene back to its place.
      if (presenting && !e.altKey && ['+', '=', '-', '_'].includes(e.key)) {
        e.preventDefault(); if (flight.current && performance.now() < flight.current.until) return;
        flight.current = null; aim.current = null; setWandering(true); void (e.key === '+' || e.key === '=' ? flow.zoomIn : flow.zoomOut)({ duration: duration / 4 }); return;
      }
      /** With the keyboard on a thumbnail and nothing selected, the shortcuts are for the scene. */
      const onScene = !presenting && !selection.length && e.target instanceof Element && !!e.target.closest('.scene-list');
      if (command) {
        if (letter === 's') { e.preventDefault(); void flushRef.current(); }
        else if (letter === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
        else if (letter === 'y') { e.preventDefault(); redo(); }
        else if (!presenting && letter === 'd') { e.preventDefault(); if (onScene) sceneActions.duplicate(index); else duplicate(); }
        else if (!presenting && letter === 'a') { e.preventDefault(); selectAll(); }
        return;
      }
      // The keys that move a slider are its own.
      if (e.altKey || (e.target instanceof HTMLInputElement && /^(Arrow|Home|End|Page)/.test(e.key))) return;
      const button = e.target instanceof Element && !!e.target.closest('button') && (e.key === 'Enter' || e.key === ' ');
      if (e.key === 'Escape') {
        if (drawing) toggleDrawing();
        else if (presenting) leave();
        else if (overview) look();
        else if (selection.length) deselect();
        else setEditingFullscreen(false);
        return;
      }
      if (button) return;
      if (letter === 'p') { toggleDrawing(); return; }
      if (letter === '0') { if (!overview) { if (presenting || scenes.length > 1) seeAll(); } else if (presenting) show(step); else look(); return; }
      const forward = ['PageDown', 'ArrowRight', 'ArrowDown'].includes(e.key), back = ['PageUp', 'ArrowLeft', 'ArrowUp'].includes(e.key);
      if (presenting) {
        if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); show(e.key === 'Home' ? 0 : slides.length - 1); }
        else if (forward || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show(overview ? step : step + 1); }
        else if (back || e.key === 'Backspace') { e.preventDefault(); show(overview ? step : step - 1); }
        return;
      }
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); go(e.key === 'Home' ? 0 : scenes.length - 1); }
      else if (selection.length && e.key.startsWith('Arrow')) {
        e.preventDefault(); if (!e.repeat) checkpoint();
        const by = (e.shiftKey ? 40 : 4) * (forward ? 1 : -1), axis = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 'x' : 'y';
        const moved = selection.map(n => shift(n, axis === 'x' ? by : 0, axis === 'y' ? by : 0)), fix = keepInside(moved.map(boxOf), frames), places = new Map(moved.map((n, i) => [n.id, shift(n, fix[i].x, fix[i].y).position]));
        setItems(items => items.map(n => places.has(n.id) ? { ...n, position: places.get(n.id)! } : n));
      } else if (forward || back) { e.preventDefault(); go(index + (forward ? 1 : -1)); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (onScene) sceneActions.remove(index); else remove(); }
      else if (e.key === 'Enter' && selection.length === 1 && selection[0].data.kind === 'text') { e.preventDefault(); checkpoint(); edit(selection[0].id); }
      else if (letter === 't') { e.preventDefault(); addText(); }
      else if (letter === 'v') setTool('select');
      else if (letter === 'h') setTool('hand');
      else if (letter === 'n') sceneActions.add(index);
      else if (e.key === ' ') e.preventDefault();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  const selectAll = () => { const ids = new Set(contentsOf(boardRef.current)[at()].map(n => n.id)); setItems(items => onlySelect(items, ids)); };
  useEffect(() => {
    const copy = (e: ClipboardEvent) => {
      const chosen = boardRef.current.nodes.filter(n => n.selected);
      if (presenting || typing(e.target) || !chosen.length || !e.clipboardData) return;
      e.preventDefault();
      const { x } = centerOf(framesOf(boardRef.current.scenes)[at()]);
      e.clipboardData.setData(COPY_TYPE, JSON.stringify({ scene: currentRef.current, nodes: cleanNodes(chosen).map(n => shift(n, -x)) }));
      e.clipboardData.setData('text/plain', chosen.map(n => n.data.text).filter(Boolean).join('\n'));
      if (e.type === 'cut') remove();
    };
    const pasteCopy = (json: string) => {
      const copied: { scene: string; nodes: SlideNodeType[] } = JSON.parse(json), items = copies(copied.nodes), scene = at(), here = insideOf(boardRef.current, scene).map(boxOf);
      const free = !items.map(boxOf).some(a => here.some(b => touching(a, b)));
      // In another scene, the same place as before, if there is nothing there.
      if (copied.scene === currentRef.current || !free) return insert(items);
      const ids = new Set(items.map(n => n.id)), frame = framesOf(boardRef.current.scenes)[scene], fix = keepInside(items.map(boxOf), [{ ...frame, x: -frame.width / 2 }]);
      change(b => { const next = fill(b, scene, [...insideOf(b, scene), ...items.map((n, i) => shift(n, fix[i].x, fix[i].y))]); return { ...next, nodes: onlySelect(next.nodes, ids) }; });
      setTool('select'); reveal(ids);
    };
    const paste = (e: ClipboardEvent) => {
      if (presenting || typing(e.target) || !e.clipboardData) return;
      const copied = e.clipboardData.getData(COPY_TYPE), text = e.clipboardData.getData('text/plain').trim(), files = Array.from(e.clipboardData.files);
      if (!copied && !files.length && !text) return;
      e.preventDefault();
      if (copied) { try { pasteCopy(copied); } catch { toast.error('Não foi possível colar.'); } }
      else if (files.length) upload(files);
      else insert([textNode(text.slice(0, 5000), text.length > 120 ? 44 : 88)]);
    };
    window.addEventListener('copy', copy); window.addEventListener('cut', copy); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('copy', copy); window.removeEventListener('cut', copy); window.removeEventListener('paste', paste); };
  });

  // --- Pointer
  const point = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  /** The scene at this place of the panel, and where in it. Close to its middle counts as the middle. */
  const spot = (e: { clientX: number; clientY: number }): Required<Pick<Place, 'scene' | 'point'>> => {
    const { x, y } = point(e), all = framesOf(boardRef.current.scenes), frame = all[sceneAt(all, x)], near = 30 / flow.getZoom(), middle = (v: number) => Math.abs(v) < near ? 0 : v;
    return { scene: frame.id, point: { x: middle(x - centerOf(frame).x), y: middle(y) } };
  };
  /** The scene of the thumbnail under the pointer. The panel says it gives React events, but gives the ones of the browser. */
  const tileAt = (e: object) => {
    const at = 'touches' in e ? (e as TouchEvent).touches[0] ?? (e as TouchEvent).changedTouches[0] : e as MouseEvent, tile = at && document.elementFromPoint?.(at.clientX, at.clientY)?.closest<HTMLElement>('[data-scene]');
    return tile ? Number(tile.dataset.scene) : null;
  };
  const hovering = useRef<{ scene: number | null; timer: number }>({ scene: null, timer: 0 });
  /** What is being dragged can go to a scene when it stops for a moment on its thumbnail. Just passing by does nothing. */
  const hover = (scene: number | null) => {
    if (hovering.current.scene === scene) return;
    clearTimeout(hovering.current.timer); setDropAt(null);
    hovering.current = { scene, timer: scene === null || scene === at() ? 0 : window.setTimeout(() => setDropAt(scene), 200) };
  };
  const inkRef = useRef<Point[]>([]);
  const finishInk = () => {
    const stroke = inkRef.current; inkRef.current = []; setInk([]);
    if (!stroke.length) return;
    const old = sketch.current, items = boardRef.current.nodes, previous = old && items.find(n => n.id === old.id);
    const near = previous && old.color === penColor && old.width === penWidth && stroke.some(p => { const b = boxOf(previous); return p.x > b.x - 50 && p.x < b.x + b.width + 50 && p.y > b.y - 50 && p.y < b.y + b.height + 50; });
    const strokes = near ? [...old.strokes, stroke] : [stroke], node = drawingNode(strokes, penColor, penWidth);
    if (near) node.id = old.id;
    // It stays where it was drawn, even over the edge of the scene, but always is part of one.
    const all = framesOf(boardRef.current.scenes), scene = presenting ? slides[step]?.scene ?? 0 : sceneAt(all, centerOf(boxOf(node)).x), [fix] = keepInside([boxOf(node)], [all[scene]], false), placed = shift(node, fix.x, fix.y);
    if (!presenting) choose(all[scene].id);
    sketch.current = { id: node.id, strokes: fix.x || fix.y ? strokes.map(line => line.map(p => ({ x: p.x + fix.x, y: p.y + fix.y }))) : strokes, color: penColor, width: penWidth };
    checkpoint();
    setItems(list => near ? list.map(n => n.id === node.id ? { ...placed, zIndex: n.zIndex } : n) : [...list, placed]);
  };
  const onNodesChange = useCallback((changes: NodeChange<SlideNodeType>[]) => {
    if (changes.some(c => c.type === 'position' || c.type === 'dimensions')) repaint();
    const byId = new Map(boardRef.current.nodes.map(n => [n.id, n])), moves = changes.flatMap(c => c.type === 'position' && c.position && c.dragging !== undefined && byId.has(c.id) ? [c] : []);
    if (moves.length) {
      const all = framesOf(boardRef.current.scenes), boxes = moves.map(m => ({ ...boxOf(byId.get(m.id)!), ...m.position! })), box = boundsOf(boxes)!, scene = sceneAt(all, centerOf(box).x), ids = new Set(moves.map(m => m.id));
      const snapped = snapBox(box, [...contentsOf(boardRef.current)[scene].filter(n => !ids.has(n.id)).map(boxOf), all[scene]], 7 / flow.getZoom());
      // It goes with the pointer inside the scenes that can be seen, and stops at their edges.
      const placed = boxes.map(b => ({ ...b, x: b.x + snapped.delta.x, y: b.y + snapped.delta.y })), fix = keepInside(placed, all.filter((f, i) => i === at() || share(f) > .3));
      moves.forEach((m, i) => { m.position = { x: placed[i].x + fix[i].x, y: placed[i].y + fix[i].y }; });
      setGuides(moves[0].dragging ? snapped.guides : []);
    }
    setItems(items => applyNodeChanges(changes, items));
    for (const c of changes) if (c.type === 'dimensions' && c.resizing === false) tuck(c.id);
    // Everything it uses is kept in references, so it never has to change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow]);
  const startDrag = (item?: SlideNodeType) => { checkpoint(); if (item) { const all = framesOf(boardRef.current.scenes); choose(all[sceneAt(all, centerOf(boxOf(item)).x)].id); } };
  /** Elements left on a thumbnail go to that scene. */
  const endDrag = (items: SlideNodeType[]) => {
    const to = dropAt, before = history.current[history.current.length - 1], ids = new Set(items.map(n => n.id));
    hover(null); setGuides([]);
    if (to === null || !before) return;
    const next = place(without(before, ids), to, before.nodes.filter(n => ids.has(n.id)));
    update({ ...next, nodes: onlySelect(next.nodes, ids) }); choose(next.scenes[to].id); look();
  };
  // Holding space moves the panel, even over the elements.
  const spaceHeld = useKeyPress('Space');
  const width = useStore(s => s.width), height = useStore(s => s.height), close = useStore(s => s.transform[2] > wholeScene(frames[index], s, covered(s)).zoom * .8);
  /** The elements to look at: the other scenes fade while one of them is in front of the camera. */
  const shown = overview || (presenting ? wandering : !close) ? undefined : here;
  /** Far enough to see all the scenes, and not so far that they get lost. */
  const farthest = width && height ? Math.min(cameraFor(boundsOf(frames)!, { width, height }).zoom * .8, wholeScene(frames[index], { width, height }).zoom * .4) : .005;
  const extent = useMemo((): CoordinateExtent => { const { x, y, width: w, height: h } = boundsOf(frames)!; return [[x - 2400, y - 2400], [x + w + 2400, y + h + 2400]]; }, [frames]);
  const background = initial.data.background || '#000000';
  const clickNode = useStable((e: ReactMouseEvent, n: SlideNodeType) => {
    if (presenting) { if (n.data.kind !== 'video') clickScene(e, n.id); else resume(); return; }
    if (drawing) return;
    choose(frames[sceneAt(frames, centerOf(boxOf(n)).x)].id);
    // Clicking on something is to work on it, even with the hand.
    if (tool === 'hand') { setTool('select'); setItems(items => onlySelect(items, new Set([n.id]))); }
    // A plain click picks one element out of a group.
    else if (!e.shiftKey && !e.ctrlKey && !e.metaKey && selection.length > 1) setItems(items => onlySelect(items, new Set([n.id])));
  });
  // What the elements need. They are drawn again only when they change, and not every time something else moves.
  const forNodes = {
    mediaSize: useStable(mediaSize), checkpoint: useStable(checkpoint), edit: useStable(edit), patch: useStable(write),
    scaleText: useStable((id: string, scale: number, fontSize: number) => setItems(items => items.map(n => n.id === id ? { ...n, data: { ...n.data, fontSize: Math.max(12, Math.min(MAX_FONT, Math.round(fontSize * scale * 10) / 10)) } } : n))),
    // After the panel has applied the new width, which would bring back the old height.
    widenText: useStable((id: string, width: number) => queueMicrotask(() => setItems(items => items.map(n => { if (n.id !== id) return n; const data = { ...n.data, autoWidth: false }, height = n.data.tight ? measureText(data, width)?.height : undefined; return { ...n, data, ...(height && { height, style: { ...n.style, height } }) }; })))),
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const context = useMemo(() => ({ ...forNodes, presenting, editing, shown }), [presenting, editing, shown]);

  const editor = <div className={`slides-editor ${fullscreen ? 'is-fullscreen' : ''} ${presenting ? 'is-presenting' : ''} ${presenting && idle && !drawing ? 'is-idle' : ''}`} data-testid="slides-editor"
    onDragOver={e => { if (!presenting) e.preventDefault(); }}
    onDrop={e => {
      if (presenting) return;
      e.preventDefault();
      // On a thumbnail, it goes to that scene. Anywhere else around the panel, to the one being edited.
      const tile = tileAt(e), to = tile !== null ? { scene: scenes[tile].id } : stage.current?.contains(e.target as Element) ? spot(e) : {};
      if (e.dataTransfer.files.length && to.scene) { choose(to.scene); if (tile !== null) look(); }
      upload(e.dataTransfer.files, to);
    }}>
    {!presenting && <header className="slides-header">
      <IconButton label="Voltar aos slides" disabled={!!uploading} onClick={async () => { if (await flush()) onBack(); }}><ArrowLeft /></IconButton>
      <input aria-label="Título da apresentação" maxLength={140} value={title} onChange={e => setTitle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none" />
      <span role="status" className="slides-save-status text-xs text-muted-foreground">{uploading || status}</span>
      <IconButton label="Salvar agora" onClick={() => void flush()}><Save /></IconButton>
      <IconButton label="Desfazer" disabled={!history.current.length} onClick={undo}><Undo2 /></IconButton>
      <IconButton label="Refazer" disabled={!future.current.length} onClick={redo}><Redo2 /></IconButton>
      <IconButton label={editingFullscreen ? 'Sair da edição em tela cheia' : 'Editar em tela cheia'} onClick={() => setEditingFullscreen(v => !v)}>{editingFullscreen ? <Minimize2 /> : <Maximize2 />}</IconButton>
      <button type="button" className="slides-present silver-button" disabled={!nodes.length} onClick={present}><Play />Apresentar</button>
    </header>}
    {!presenting && <div className="slides-bar">
      <div className="slides-quickbar" role="toolbar" aria-label="Adicionar ao slide">
        <IconButton label="Selecionar e mover objetos (V)" active={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 /></IconButton>
        <IconButton label="Mover painel (H)" active={tool === 'hand'} onClick={() => setTool('hand')}><Hand /></IconButton>
        <span className="slides-toolbar-divider" aria-hidden="true" />
        <button type="button" title="Texto (T)" onClick={() => addText()}><Type />Texto</button>
        <button type="button" onClick={() => imageInput.current?.click()}><ImagePlus />Imagem</button>
        <button type="button" onClick={() => videoInput.current?.click()}><Video />Vídeo</button>
        <EmojiPicker icon={<Smile />} onPick={emoji => insert([create({ kind: 'emoji', emoji }, 300, 300)])} />
        <button type="button" title="Desenhar (P)" aria-pressed={drawing} onClick={toggleDrawing}><Pencil />Desenhar</button>
        <LogoPicker icon={<Shapes />} onPick={(icon, name) => insert([create({ kind: 'logo', icon, name }, 220, 220)])} />
      </div>
      <div className="slides-context">
        {drawing ? <div className="slides-selection" role="toolbar" aria-label="Opções do desenho"><Colors label="Cor do lápis" value={penColor} onChange={setPenColor} /><Thickness value={penWidth} onChange={setPenWidth} /><button type="button" className="slides-textbutton is-main" onClick={toggleDrawing}>Pronto</button></div>
          : selection.length > 0 && <SelectionBar selection={selection} patch={patch} setTextSize={setTextSize} checkpoint={checkpoint} caption={caption} arrange={arrange} layer={layer} duplicate={duplicate} remove={remove} />}
      </div>
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-tool" title="Mais opções" aria-label="Mais opções"><MoreHorizontal /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => { setLink(''); setLinkKind('image'); }}><Link2 />Imagem ou vídeo por link</DropdownMenuItem>
          <DropdownMenuItem disabled={!contents[index].length} onSelect={selectAll}><Scan />Selecionar tudo da cena</DropdownMenuItem>
          <DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setHelp(true)}><HelpCircle />Como usar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>}
    <div ref={stage} className={`slides-stage is-${tool}`}
      onPointerDownCapture={() => { const at = document.activeElement; if (at instanceof HTMLElement && at.closest('.scene-strip')) at.blur(); }}
      onDoubleClick={e => { if (!presenting && tool === 'select' && e.target instanceof Element && e.target.classList.contains('react-flow__pane')) { const to = spot(e); choose(to.scene); addText(to); } }}>
      <ReactFlow<SlideNodeType> nodes={nodes} edges={[]} nodeTypes={nodeTypes}
        defaultViewport={view.current} minZoom={farthest} maxZoom={5} translateExtent={presenting ? ANYWHERE : extent}
        onInit={() => look(0)}
        onNodesChange={onNodesChange}
        onNodeDragStart={(_, node) => startDrag(node)} onNodeDrag={e => hover(tileAt(e))} onNodeDragStop={(_, __, items) => endDrag(items)}
        onSelectionDragStart={(_, items) => startDrag(items[0])} onSelectionDrag={e => hover(tileAt(e))} onSelectionDragStop={(_, items) => endDrag(items)}
        onMove={(e, v) => { view.current = v; repaint(); if (e && (v.x !== swipe.current?.from.x || v.y !== swipe.current.from.y || v.zoom !== swipe.current.from.zoom)) { aim.current = null; if (presenting) setWandering(true); else setOverview(false); } }}
        onMoveStart={(e, v) => { if (e) swipe.current = { from: v, aim: aim.current }; }}
        onMoveEnd={(e, v) => { view.current = v; const old = swipe.current; if (!e || !old) return; swipe.current = null; if (presenting) settle(old.from, v, e); else if (v.x !== old.from.x || v.y !== old.from.y || v.zoom !== old.from.zoom) follow(); }}
        nodesDraggable={!presenting && tool === 'select' && !spaceHeld} nodesConnectable={false} disableKeyboardA11y multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        elementsSelectable={!presenting && tool === 'select'} elevateNodesOnSelect={false} autoPanOnNodeDrag={false}
        panOnDrag={tool === 'hand' || presenting ? true : [1, 2]}
        selectionOnDrag={!presenting && tool === 'select'} panActivationKeyCode={presenting ? null : 'Space'}
        zoomOnScroll zoomOnPinch zoomOnDoubleClick={false} deleteKeyCode={null} paneClickDistance={4}
        onPaneClick={e => {
          setEditing(null);
          if (presenting) return clickScene(e);
          const { x } = point(e), on = frames.find(f => x >= f.x && x <= f.x + f.width); if (on) choose(on.id);
        }}
        onNodeClick={clickNode}
        style={{ backgroundColor: presenting ? background : AROUND }} aria-label="Painel livre de slides">
        {!presenting && <Frames frames={frames} contents={contents} current={index} background={background} overview={overview} covered={covered({ width, height })} onOpen={go} />}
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
        {presenting && <span className="slides-scene-status sr-only" aria-live="polite">{overview ? `${slides.length} cenas` : `${step + 1} / ${slides.length}`}</span>}
        {presenting && corner && !idle && <Panel position="bottom-right"><div className="slides-mini" role="toolbar" aria-label="Apresentação">
          <span>{overview ? slides.length : `${step + 1}/${slides.length}`}</span>
          <button type="button" title="Lápis (P)" aria-label="Lápis" aria-pressed={drawing} onClick={toggleDrawing}><Pencil /></button>
          <button type="button" title="Sair (Esc)" aria-label="Sair da apresentação" onClick={leave}><X /></button>
        </div></Panel>}
      </ReactFlow>
      {!presenting && deleted && <p role="status" className="slides-notice">Cena {deleted.scene} excluída<button type="button" onClick={undo}>Desfazer</button></p>}
    </div>
    {!presenting && <SceneStrip scenes={scenes} contents={contents} current={index} overview={overview} dropAt={dropAt} actions={sceneActions} />}
    <input hidden multiple ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <input hidden multiple ref={videoInput} type="file" accept="video/mp4,video/webm,video/ogg,video/quicktime" onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    <Dialog open={!!linkKind} onOpenChange={open => { if (!open) setLinkKind(null); }}><DialogContent><DialogHeader><DialogTitle>Imagem ou vídeo por link</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Use o endereço direto de uma imagem ou vídeo. Links de páginas do YouTube e Instagram não são arquivos de vídeo.</p><select className="rounded border border-border bg-secondary p-2" aria-label="Tipo de mídia" value={linkKind || 'image'} onChange={e => setLinkKind(e.target.value as 'image' | 'video')}><option value="image">Imagem</option><option value="video">Vídeo</option></select><input aria-label="Endereço da mídia" placeholder="https://…" className="rounded border border-border bg-secondary p-2" value={link} onChange={e => setLink(e.target.value)} /><button className="rounded bg-primary p-2 text-primary-foreground" onClick={() => { const url = safeMediaUrl(link); if (!url) return toast.error('Informe um endereço http ou https válido.'); const scene = currentRef.current; void mediaNode(linkKind!, url, 'Mídia por link', url).then(node => { if (mounted.current) insert([node], { scene }); }); setLinkKind(null); }}>Adicionar</button></DialogContent></Dialog>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent><DialogHeader><DialogTitle>Como usar</DialogTitle></DialogHeader><ul className="list-disc space-y-2 pl-4 text-sm">
      <li>Cada cena é uma tela preta. O que você coloca nela fica nela, em qualquer lugar da tela.</li>
      <li>Embaixo ficam as cenas, na ordem da apresentação. Clique em uma para abrir e arraste para mudar a ordem. O ⋯ de cada uma duplica, junta com a próxima ou exclui.</li>
      <li>Nova cena (N) cria uma tela vazia logo depois da que está aberta. Cenas vazias não aparecem na apresentação.</li>
      <li>Para levar algo para outra cena, arraste até a miniatura dela, ou use Ctrl+X e Ctrl+V.</li>
      <li>Texto, Imagem, Vídeo, Emoji e Logo entram ao lado do que já está na cena. Também dá para colar (Ctrl+V), arrastar arquivos e dar dois cliques no fundo para escrever ali.</li>
      <li>Em Desenhar, faça setas, círculos e rabiscos à mão, por cima de qualquer coisa. Aperte Esc quando terminar.</li>
      <li>Ao apresentar, cada cena aparece ampliada para encher a tela. Clique, use as setas do teclado ou arraste para o lado para mudar de cena. A tecla 0 mostra tudo, P liga o lápis e Esc sai. Nada aparece além do slide; leve o mouse ao canto de baixo, à direita, para ver o controle. No celular, arraste para baixo para sair.</li>
      <li>Zoom na apresentação: roda do mouse ou as teclas + e -. A tela fica onde você deixar; mude de cena para voltar ao normal.</li>
      <li>Vídeo na apresentação: clique nele para tocar ou pausar.</li>
      <li>Ao editar, a roda do mouse dá zoom e Espaço + arrastar move a tela. Clique na miniatura para voltar a ver a cena inteira. Ctrl+Z desfaz. Tudo é salvo sozinho.</li>
    </ul></DialogContent></Dialog>
  </div>;
  void historyVersion;
  return <SlideContext.Provider value={context}><div ref={placeholder} />{createPortal(editor, portalHost)}</SlideContext.Provider>;
}
// Keep one portal host stable so entering presentation never remounts the canvas or interrupts videos.

export function SlidesEditor(props: Props) { return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>; }
