import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, Panel, ViewportPortal, applyNodeChanges, useReactFlow, type NodeChange, type Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AlignCenter, ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowUpDown, ChevronDown, Copy, Download, Eraser, FileJson, FileText, Hand, HelpCircle, Image as ImageIcon, ImagePlus, Images, Layers, LayoutGrid, Link2, Lock, Maximize2, Minimize2, Minus, MonitorUp, MoreHorizontal, MousePointer2, PanelRight, Pencil, Play, Plus, Presentation, Redo2, Save, Scan, Shapes, Square, SquarePen, Trash2, Type, Undo2, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { SlideNode } from './SlideNode';
import { SlideContext } from './context';
import { IconButton } from './controls';
import { ShapeContent, SlideNumber } from './elements';
import { Filmstrip } from './Filmstrip';
import { parseCopiedNodes } from './import';
import { Inspector, SHAPE_LABELS } from './Inspector';
import { LayoutMenu } from './LayoutMenu';
import { buildLayout, FORMATS, newPage, type LayoutId } from './layouts';
import { alignSlideNodesCenter, alignToBox, arrangeSlideNodes, centerSlideNodes, distributeNodes, type Edge } from './layout';
import { boardToSlide, copyNodes, duplicatePage, insertPage, movePage, removePage } from './pages';
import { Overview, PresenterBar, SpeakerWindow } from './Presenter';
import { snapBox, type Guide } from './snap';
import { applyTheme, fill, isLight, pageBackground, paint, themeOf } from './theme';
import { BOARD_ID, boundsOf, cleanNodes, drawingNode, fitMediaNode, nodeSize, nodesOn, onlyBoard, pageIdOf, pagesOf, safeMediaUrl, type ShapeKind, type SlideData, type SlideItem, type SlideNode as SlideNodeType, type SlidePage, type SlideRow, type SlideSettings } from './types';
import { useSlideExport } from './useSlideExport';
import { BrandIcon, MIND_ICONS } from '../mindmap/BrandIcons';
import './slides.css';

const nodeTypes = { slide: SlideNode };
const COPY_TYPE = 'application/x-organizafy-slides';
const SHAPES: { id: ShapeKind; width: number; height: number }[] = [
  { id: 'rect', width: 280, height: 180 }, { id: 'ellipse', width: 200, height: 200 }, { id: 'triangle', width: 220, height: 190 }, { id: 'diamond', width: 200, height: 200 },
  { id: 'star', width: 210, height: 200 }, { id: 'arrow', width: 280, height: 32 }, { id: 'line', width: 280, height: 16 },
];
type Tool = 'select' | 'hand' | 'pencil' | 'eraser';
type Snapshot = { title: string; data: SlideData };
type Frame = { pages: SlidePage[]; nodes: SlideNodeType[]; settings: SlideSettings; pageId: string };
type Props = { fitOnOpen?: boolean; presentOnOpen?: boolean; row: SlideRow; userId: string; onBack: () => void; onSave: (title: string, data: SlideData) => Promise<boolean>; onUpload: (file: File) => Promise<{ src: string; storagePath: string }> };

const settingsOf = ({ background, showGrid, theme, transition, showNumbers }: SlideData): SlideSettings => ({ background, showGrid, theme, transition, showNumbers });
/** The stored document. An untouched free panel is written exactly as it was before slides existed. */
function toData(base: SlideData, frame: Omit<Frame, 'pageId'>, viewport: Viewport): SlideData {
  const { pages: _pages, ...rest } = base;
  return { ...rest, ...frame.settings, kind: 'slides', version: 1, ...(onlyBoard(frame.pages) ? {} : { pages: frame.pages }), nodes: cleanNodes(frame.nodes), viewport };
}
const serialize = (title: string, data: SlideData) => JSON.stringify({ title, data: toData(data, { pages: pagesOf(data), nodes: data.nodes, settings: settingsOf(data) }, data.viewport) });
const typing = (target: EventTarget | null) => target instanceof Element && !!target.closest('input:not([type=range]):not([type=color]):not([type=checkbox]),textarea,select,[contenteditable=true],[role=dialog],[role=menu]');

function Canvas({ fitOnOpen = false, presentOnOpen = false, row, userId, onBack, onSave, onUpload }: Props) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [portalHost] = useState(() => document.createElement('div'));
  const cacheKey = `organizafyd:slides:${userId}:${row.id}`;
  const [initial] = useState<Snapshot>(() => {
    try { const saved = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (saved?.data?.kind === 'slides' && Array.isArray(saved.data.nodes) && saved.at > Date.parse(row.updated_at)) return saved; } catch { /* Cloud copy remains available. */ }
    return { title: row.title, data: row.data };
  });
  const [title, setTitle] = useState(initial.title);
  const [nodes, setNodes] = useState<SlideNodeType[]>(initial.data.nodes);
  const [pages, setPages] = useState<SlidePage[]>(() => pagesOf(initial.data));
  const [settings, setSettings] = useState<SlideSettings>(() => settingsOf(initial.data));
  const [pageId, setPageId] = useState(pages[0].id);
  const [viewport, setViewport] = useState(initial.data.viewport);
  const [tool, setTool] = useState<Tool>('select');
  const [presenting, setPresenting] = useState(false);
  const [editingFullscreen, setEditingFullscreen] = useState(false);
  const fullscreen = presenting || editingFullscreen;
  const [controlsHidden, setControlsHidden] = useState(false);
  useLayoutEffect(() => {
    const parent = fullscreen ? document.body : placeholder.current;
    parent?.appendChild(portalHost);
    return () => { portalHost.remove(); };
  }, [fullscreen, portalHost]);
  const [editing, setEditingId] = useState<string | null>(null);
  const [color, setColor] = useState('#f4f4f5');
  const [penWidth, setPenWidth] = useState(3);
  const [ink, setInk] = useState<{ x: number; y: number }[]>([]);
  const [status, setStatus] = useState('Salvo');
  const [uploading, setUploading] = useState(false);
  const [linkKind, setLinkKind] = useState<'image' | 'video' | null>(null);
  const [link, setLink] = useState('');
  const [logosOpen, setLogosOpen] = useState(false);
  const [logoQuery, setLogoQuery] = useState('');
  const [sidebar, setSidebar] = useState<'slides' | 'elements' | null>('slides');
  // Until the person decides: always visible on wide screens, only with a selection on phones.
  const [inspector, setInspector] = useState<'auto' | 'open' | 'closed'>('auto');
  const [elementQuery, setElementQuery] = useState('');
  const [help, setHelp] = useState(false);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [narrow, setNarrow] = useState(false);
  const [overview, setOverview] = useState(false);
  const [laser, setLaser] = useState(false);
  const [blackout, setBlackout] = useState(false);
  const [barVisible, setBarVisible] = useState(true);
  const [speaker, setSpeaker] = useState<Window | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const history = useRef<Frame[]>([]);
  const future = useRef<Frame[]>([]);
  const lastCheckpoint = useRef({ tag: '', at: 0 });
  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const page = pages.find(p => p.id === pageId) ?? pages[0];
  const pageIndex = pages.indexOf(page);
  const deck = pages.some(p => !p.free);
  const current = useRef<Frame>({ pages, nodes, settings, pageId: page.id }); current.current = { pages, nodes, settings, pageId: page.id };
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const laserDot = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const replacing = useRef<string | null>(null);
  const removedToast = useRef<string | number | undefined>(undefined);
  const dragging = useRef(false);
  const freeMove = useRef(false);
  const autoFit = useRef(true);
  const mounted = useRef(true);
  const flow = useReactFlow<SlideNodeType>();
  const { exporting, run: runExport } = useSlideExport();
  const callbacks = useRef({ onSave, onUpload }); callbacks.current = { onSave, onUpload };
  const data = useMemo(() => toData(initial.data, { pages, nodes, settings }, viewport), [initial, pages, nodes, settings, viewport]);
  const serialized = useMemo(() => JSON.stringify({ title, data }), [title, data]);
  const latest = useRef(serialized); latest.current = serialized;
  const saved = useRef<string | null>(null);
  saved.current ??= serialize(row.title, row.data);
  const pending = useRef<Promise<boolean> | null>(null);
  const pageNodes = useMemo(() => nodesOn(nodes, page.id), [nodes, page.id]);
  const selected = pageNodes.filter(n => n.selected);
  const theme = themeOf(settings.theme);
  const background = pageBackground(page, settings);
  const inset = Math.min(page.width, page.height) / 720;
  const slideSize = pages.find(p => !p.free) ?? FORMATS[0];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reduceMotion ? 0 : 360;

  // React Flow reads the size and lock from the node; both live in the document.
  const [display] = useState(() => new WeakMap<SlideNodeType, SlideNodeType>());
  const flowNodes = pageNodes.map(node => {
    let shown = display.get(node);
    if (!shown) { shown = { ...node, draggable: !node.data.locked, width: node.width ?? (Number(node.style?.width) || undefined), height: node.height ?? (Number(node.style?.height) || undefined) }; display.set(node, shown); }
    return shown;
  });

  /* ---------------------------------------------------------------- history */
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
    const fitFrame = (frame: Frame) => { const next = fit(frame.nodes); return next === frame.nodes ? frame : { ...frame, nodes: next }; };
    history.current = history.current.map(fitFrame);
    future.current = future.current.map(fitFrame);
  };
  const frame = (): Frame => ({ ...current.current, nodes: cleanNodes(current.current.nodes) });
  /** A tag joins a burst of small changes (color picker, arrow keys, typing notes) in one undo step. */
  const checkpoint = (tag = '') => {
    const now = Date.now(), last = lastCheckpoint.current;
    lastCheckpoint.current = { tag, at: now };
    if (tag && tag === last.tag && now - last.at < 900) return;
    history.current = [...history.current.slice(-59), frame()]; future.current = []; setHistoryVersion(v => v + 1);
  };
  const change = (fn: (n: SlideNodeType[]) => SlideNodeType[], tag?: string) => { checkpoint(tag); setNodes(n => fn(n)); };
  const restore = (from: typeof history, to: typeof history) => {
    const target = from.current.pop(); if (!target) return;
    const keep = new Set(nodesRef.current.filter(n => n.selected).map(n => n.id));
    to.current.push(frame());
    lastCheckpoint.current = { tag: '', at: 0 };
    setPages(target.pages); setSettings(target.settings); setPageId(target.pageId);
    setNodes(target.nodes.map(n => keep.has(n.id) ? { ...n, selected: true } : n));
    setEditingId(null); setHistoryVersion(v => v + 1);
  };
  const undo = () => restore(history, future);
  const redo = () => restore(future, history);

  /* --------------------------------------------------------------- elements */
  const isSelected = (n: SlideNodeType) => !!n.selected && pageIdOf(n) === page.id;
  const setEditing = (id: string | null) => {
    // A text box left empty would become an invisible object.
    if (!id && editing) setNodes(ns => ns.some(n => n.id === editing && !n.data.text?.trim()) ? ns.filter(n => n.id !== editing) : ns);
    setEditingId(id);
  };
  const deselect = () => setNodes(ns => ns.some(n => n.selected) ? ns.map(n => n.selected ? { ...n, selected: false } : n) : ns);
  const patch = (item: Partial<SlideItem>, tag?: string) => {
    if (tag !== 'drag') checkpoint(tag);
    setNodes(ns => ns.map(n => isSelected(n) ? { ...n, data: { ...n.data, ...item } } : n));
  };
  const patchPage = (value: Partial<SlidePage>, tag?: string) => { checkpoint(tag && `${tag}:${page.id}`); setPages(ps => ps.map(p => p.id === page.id ? { ...p, ...value } : p)); };
  const patchSettings = (value: SlideSettings, tag?: string) => { checkpoint(tag); setSettings(s => ({ ...s, ...value })); };
  const chooseTheme = (id: string) => { checkpoint(); setSettings(s => ({ ...s, theme: id })); setNodes(ns => applyTheme(ns, themeOf(id))); };
  const setTextSize = (value: number, recordHistory = true) => {
    const fontSize = Math.max(12, Math.min(160, Math.round(value)));
    if (recordHistory) checkpoint();
    setNodes(items => items.map(node => isSelected(node) && node.data.kind === 'text' ? { ...node, data: { ...node.data, fontSize } } : node));
  };
  const onPage = (fn: (items: SlideNodeType[]) => SlideNodeType[]) => change(ns => { const next = new Map(fn(nodesOn(ns, page.id)).map(n => [n.id, n])); return ns.map(n => next.get(n.id) ?? n); });
  const arrange = (mode: 'row' | 'column' | 'grid') => { setEditing(null); onPage(ns => arrangeSlideNodes(ns, mode)); };
  const remove = () => { if (!nodesRef.current.some(n => isSelected(n) && !n.data.locked)) return; change(ns => ns.filter(n => !isSelected(n) || n.data.locked)); setEditingId(null); };
  const center = () => {
    if (!page.free) return { x: page.width / 2, y: page.height / 2 };
    const r = stage.current?.getBoundingClientRect();
    return flow.screenToFlowPosition({ x: (r?.left || 0) + (r?.width || 800) / 2, y: (r?.top || 0) + (r?.height || 600) / 2 });
  };
  const centerCollection = (direction: 'horizontal' | 'vertical') => { if (!pageNodes.length) return; const target = center(); setEditing(null); onPage(ns => centerSlideNodes(ns, direction, target).nodes); };
  const alignCollection = () => { if (!pageNodes.length) return; const targetX = center().x; setEditing(null); onPage(ns => alignSlideNodesCenter(ns, targetX)); };
  const align = (edge: Edge) => {
    const ids = new Set(selected.map(n => n.id));
    const box = selected.length > 1 ? boundsOf(selected)! : { x: 0, y: 0, width: page.width, height: page.height };
    onPage(ns => alignToBox(ns, ids, edge, box));
  };
  const distribute = (axis: 'x' | 'y') => { const ids = new Set(selected.map(n => n.id)); onPage(ns => distributeNodes(ns, ids, axis)); };
  const layer = (to: 'front' | 'back') => onPage(ns => { const levels = ns.map(n => n.zIndex || 0); const z = to === 'front' ? Math.max(0, ...levels) + 1 : Math.min(0, ...levels) - 1; return ns.map(n => n.selected ? { ...n, zIndex: z } : n); });
  const move = ({ x, y, width, height }: Partial<{ x: number; y: number; width: number; height: number }>) => change(ns => ns.map(n => {
    if (!isSelected(n)) return n;
    const size = nodeSize(n), next = { width: width ?? size.width, height: height ?? size.height };
    return { ...n, position: { x: x ?? n.position.x, y: y ?? n.position.y }, ...next, style: { ...n.style, ...next } };
  }));
  const nudge = (dx: number, dy: number) => change(ns => ns.map(n => isSelected(n) && !n.data.locked ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n), 'nudge');
  const grow = (id: string, height: number) => setNodes(ns => ns.map(n => n.id === id && nodeSize(n).height < height ? { ...n, height, width: nodeSize(n).width, style: { ...n.style, width: nodeSize(n).width, height } } : n));
  const place = (items: SlideNodeType[]) => {
    const top = Math.max(0, ...nodesOn(nodesRef.current, page.id).map(n => n.zIndex || 0));
    change(ns => [...ns.map(n => n.selected ? { ...n, selected: false } : n), ...items.map((n, i) => ({ ...n, zIndex: top + 1 + i, selected: true }))]);
    setTool('select');
  };
  const add = (item: SlideItem, w = 420, h = 260) => {
    const p = center(), id = crypto.randomUUID();
    let x = p.x - w / 2, y = p.y - h / 2;
    while (nodesOn(nodesRef.current, page.id).some(n => Math.abs(n.position.x - x) < 4 && Math.abs(n.position.y - y) < 4)) { x += 24; y += 24; }
    place([{ id, type: 'slide', position: { x, y }, style: { width: w, height: h }, width: w, height: h, data: { ...item, ...(!page.free && { page: page.id }) } }]);
    return id;
  };
  const addText = () => {
    const id = page.free ? add({ kind: 'text', text: 'Escreva sua ideia', fontSize: 36, bold: true, color: '#f4f4f5', background: '#18181b' })
      : add({ kind: 'text', text: 'Escreva sua ideia', fontSize: Math.min(160, Math.round(32 * inset)), padding: Math.round(8 * inset), background: 'transparent', ...paint(theme, 'text') }, 520 * inset, 64 * inset);
    setEditing(id);
  };
  const addShape = (shape: (typeof SHAPES)[number]) => {
    const line = shape.id === 'line' || shape.id === 'arrow';
    add({ kind: 'shape', shape: shape.id, fontSize: 24, strokeWidth: line ? 4 : 0, ...(page.free ? { color: '#c8cedd', background: '#c8cedd' } : { ...paint(theme, 'accent'), ...fill(theme, 'accent') }), ...(line && { background: 'transparent', backgroundRole: undefined }), ...(shape.id === 'rect' && { radius: 12 }) }, shape.width * inset, shape.height * inset);
  };
  const addLogo = (icon: (typeof MIND_ICONS)[number]) => { add({ kind: 'logo', icon: icon.id, name: icon.label, background: 'transparent', fontSize: 24, ...(page.free ? { color: '#f4f4f5' } : paint(theme, 'title')) }, 120 * inset, 120 * inset); setLogosOpen(false); };
  const addMedia = (kind: 'image' | 'video', src: string, name: string, storagePath?: string) => add({ kind, src, storagePath, name, fontSize: 24, color: '#f4f4f5', background: 'transparent' }, 480 * inset, 300 * inset);
  const chooseImage = (id: string) => { replacing.current = id; imageInput.current?.click(); };
  const upload = async (files: FileList | File[] | null) => {
    const target = replacing.current; replacing.current = null;
    if (!files?.length || uploading) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (!/^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|ogg|quicktime))$/.test(file.type)) { toast.error(`Formato não aceito: ${file.name}`); continue; }
        if (file.size > 50 * 1024 * 1024) { toast.error(`${file.name}: o limite é 50 MB por arquivo.`); continue; }
        try {
          const media = await callbacks.current.onUpload(file);
          if (!mounted.current) continue;
          const image = file.type.startsWith('image/');
          if (target && image && nodesRef.current.some(n => n.id === target)) change(ns => ns.map(n => n.id === target ? { ...n, data: { ...n.data, src: media.src, storagePath: media.storagePath, name: file.name, placeholder: undefined, naturalWidth: undefined, naturalHeight: undefined } } : n));
          else actions.current.addMedia(image ? 'image' : 'video', media.src, file.name, media.storagePath);
        } catch (error) { const detail = error instanceof Error ? error.message : (error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Tente novamente.'); toast.error(`Não foi possível enviar ${file.name}: ${detail}`); }
      }
    } finally { if (mounted.current) setUploading(false); }
  };
  const paste = (items: SlideNodeType[]) => {
    if (!items.length) return;
    const occupied = nodesOn(nodesRef.current, page.id);
    const overlaps = items.some(item => occupied.some(n => Math.abs(n.position.x - item.position.x) < 4 && Math.abs(n.position.y - item.position.y) < 4));
    place(copyNodes(items, page.id, overlaps ? 24 : 0));
  };
  const duplicate = () => place(copyNodes(cleanNodes(nodesRef.current.filter(isSelected)), page.id, 24));
  const selectAll = () => setNodes(ns => ns.map(n => pageIdOf(n) === page.id ? { ...n, selected: !n.data.locked } : n));

  /* ------------------------------------------------------------------ slides */
  const goTo = (id: string) => { if (id === page.id) return; setEditing(null); deselect(); setGuides([]); setPageId(id); };
  const applyDeck = (next: { pages: SlidePage[]; nodes: SlideNodeType[] }, id?: string) => { checkpoint(); setEditingId(null); setPages(next.pages); setNodes(next.nodes.map(n => n.selected ? { ...n, selected: false } : n)); if (id) setPageId(id); };
  const addPage = (layout: LayoutId) => { const created = newPage(slideSize); applyDeck(insertPage(current.current, created, buildLayout(layout, created, theme), page.id), created.id); };
  const copyPage = (id: string) => { const next = duplicatePage(current.current, id); if (next.page) applyDeck(next, next.page.id); };
  const deletePage = (id: string) => {
    if (pages.length < 2) return;
    const index = pages.findIndex(p => p.id === id);
    applyDeck(removePage(current.current, id), id === page.id ? (pages[index + 1] ?? pages[index - 1]).id : undefined);
    removedToast.current = toast('Slide excluído.', { action: { label: 'Desfazer', onClick: () => actions.current.undo() } });
  };
  const reorder = (id: string, to: number) => { const next = movePage(pages, id, to); if (next !== pages) applyDeck({ pages: next, nodes }, page.id); };
  const convertBoard = () => { const next = boardToSlide(current.current, settings.background ?? '#06060a'); if (next.page) applyDeck(next, next.page.id); };

  /* ------------------------------------------------------------------ saving */
  async function flush(): Promise<boolean> {
    if (pending.current) return pending.current;
    const run = async () => {
      while (saved.current !== latest.current) {
        const value = latest.current;
        const next: Snapshot = JSON.parse(value);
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
    const timer = window.setTimeout(() => void flushRef.current(), 900);
    const backup = () => { try { localStorage.setItem(cacheKey, JSON.stringify({ ...JSON.parse(serialized), at: Date.now() })); } catch { /* beforeunload still guards cloud failures. */ } };
    // Dragging changes the document on every frame; only then the recovery copy waits for a pause.
    let cache = 0;
    if (dragging.current) cache = window.setTimeout(backup, 150); else backup();
    return () => { clearTimeout(timer); clearTimeout(cache); };
  }, [serialized, cacheKey]);
  useEffect(() => {
    mounted.current = true;
    const warn = (e: BeforeUnloadEvent) => { if (saved.current !== latest.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { mounted.current = false; window.removeEventListener('beforeunload', warn); if (removedToast.current !== undefined) toast.dismiss(removedToast.current); void flushRef.current(); };
  }, []);
  useEffect(() => {
    if (!fullscreen) return;
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, [fullscreen]);

  /* ------------------------------------------------------------------ camera */
  const fitPage = (animated = false) => {
    const r = stage.current?.getBoundingClientRect();
    if (!r?.width || !r.height) return;
    autoFit.current = true;
    const box = page.free ? boundsOf(nodesOn(current.current.nodes, page.id)) : { x: 0, y: 0, width: page.width, height: page.height };
    if (!box) return;
    // The free panel gets some air; a slide fills the screen while presenting.
    const pad = page.free ? 48 : presenting ? 0 : r.width < 600 ? 14 : 36, bottom = page.free || !presenting ? 62 : 0;
    const zoom = Math.max(.05, Math.min(page.free ? 1.5 : 5, (r.width - pad * 2) / box.width, (r.height - pad - bottom) / box.height));
    void flow.setViewport({ x: (r.width - box.width * zoom) / 2 - box.x * zoom, y: pad + (r.height - pad - bottom - box.height * zoom) / 2 - box.y * zoom, zoom }, { duration: animated ? duration : 0 });
  };
  const presentingRef = useRef(presenting); presentingRef.current = presenting;
  const fitRef = useRef(fitPage); fitRef.current = fitPage;
  const showPage = () => fitPage(true);
  const opened = useRef(false);
  useLayoutEffect(() => {
    // The free panel reopens where it was left; slides are always framed.
    if (page.free && !presenting) { if (opened.current) void flow.setViewport(viewport); opened.current = true; return; }
    opened.current = true;
    if (page.free && !deck) return;
    fitRef.current();
  }, [page.id, presenting]); // eslint-disable-line react-hooks/exhaustive-deps -- camera moves only when the slide or mode changes
  useEffect(() => {
    if (!stage.current || !root.current) return;
    const observer = new ResizeObserver(() => {
      const r = stage.current?.getBoundingClientRect(), width = root.current?.getBoundingClientRect().width ?? 0;
      if (!r) return;
      setStageSize(size => size.width === r.width && size.height === r.height ? size : { width: r.width, height: r.height });
      setNarrow(width > 0 && width < 760);
      const { pages: all, pageId: shown } = current.current;
      // A free panel is only framed for the audience. While editing it stays where it was left.
      if (autoFit.current && (!all.find(p => p.id === shown)?.free || (presentingRef.current && all.some(p => !p.free)))) fitRef.current();
    });
    observer.observe(stage.current); observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const focus = (n: SlideNodeType) => { if (tool !== 'eraser') { autoFit.current = false; void flow.fitView({ nodes: [{ id: n.id }], padding: .16, duration, maxZoom: 2.5 }); } };

  /* ------------------------------------------------------------ presentation */
  const leaveFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined); };
  const stopPresenting = () => { setPresenting(false); setOverview(false); setLaser(false); setBlackout(false); setTool('select'); leaveFullscreen(); };
  const present = ({ fromStart = false, withSpeaker = false } = {}) => {
    setControlsHidden(false); setEditing(null); deselect(); setTool('hand'); setBarVisible(true);
    toast.dismiss();
    if (deck && fromStart) setPageId(pages[0].id);
    setPresenting(true);
    if (withSpeaker) openSpeaker();
    else if (deck) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const openSpeaker = () => {
    if (speaker && !speaker.closed) { speaker.focus(); return; }
    const win = window.open('', 'organizafy-apresentador', 'popup,width=1000,height=680');
    if (!win) { toast.error('O navegador bloqueou a janela. Permita pop-ups para usar a tela do apresentador.'); return; }
    setSpeaker(win);
  };
  const go = (index: number) => { const next = pages[Math.max(0, Math.min(pages.length - 1, index))]; setOverview(false); setBlackout(false); if (next && next.id !== page.id) { setPageId(next.id); if (tool === 'pencil') setTool('hand'); } };
  const speakerRef = useRef(speaker); speakerRef.current = speaker;
  useEffect(() => {
    // Esc in the browser's fullscreen never reaches the page as a key press.
    const change = () => { if (!document.fullscreenElement && presentingRef.current && !speakerRef.current) actions.current.stopPresenting(); };
    document.addEventListener('fullscreenchange', change);
    return () => { document.removeEventListener('fullscreenchange', change); speakerRef.current?.close(); if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined); };
  }, []);
  useEffect(() => { if (!presenting && speaker) { speaker.close(); setSpeaker(null); } }, [presenting, speaker]);
  const closeSpeaker = useCallback(() => setSpeaker(null), []);
  useEffect(() => { if (presentOnOpen) actions.current.present({ fromStart: true }); }, [presentOnOpen]);
  useLayoutEffect(() => {
    if (!presenting || !deck) return;
    stage.current?.querySelectorAll('video').forEach(video => video.pause());
    const transition = settings.transition ?? 'fade';
    if (transition === 'none' || reduceMotion) return;
    stage.current?.querySelector('.react-flow')?.animate?.(transition === 'fade' ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: 'translateX(5%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }, [page.id, presenting]); // eslint-disable-line react-hooks/exhaustive-deps -- plays once per slide
  useEffect(() => {
    if (!presenting || !deck) return;
    let timer = 0;
    const wake = (e?: PointerEvent) => {
      setBarVisible(true); clearTimeout(timer);
      timer = window.setTimeout(() => { if (!root.current?.querySelector('.slides-presenter-bar:hover, .slides-presenter-bar :focus-visible')) setBarVisible(false); }, 2600);
      if (e && laserDot.current) laserDot.current.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    };
    wake();
    window.addEventListener('pointermove', wake); window.addEventListener('pointerdown', wake);
    return () => { clearTimeout(timer); window.removeEventListener('pointermove', wake); window.removeEventListener('pointerdown', wake); };
  }, [presenting, deck]);
  const presentKey = (e: KeyboardEvent) => {
    const onButton = e.target instanceof Element && !!e.target.closest('button') && [' ', 'Enter'].includes(e.key);
    if (e.ctrlKey || e.metaKey || e.altKey || onButton) return false;
    if (e.key === 'Escape') { if (overview) setOverview(false); else if (blackout) setBlackout(false); else stopPresenting(); return true; }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const to = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(key) ? pageIndex + 1 : ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key) ? pageIndex - 1 : key === 'Home' ? 0 : key === 'End' ? pages.length - 1 : null;
    if (to !== null) { if (overview) return false; go(to); return true; }
    if (key === 'g') { setOverview(v => !v); return true; }
    if (key === 'l') { setLaser(v => !v); return true; }
    if (key === 'b' || key === '.') { setBlackout(v => !v); return true; }
    return false;
  };
  const speakerKey = useCallback((e: KeyboardEvent) => { if (e.key !== 'Escape' && actions.current.presentKey(e)) e.preventDefault(); }, []);
  const advance = (target: EventTarget | null) => {
    if (!presenting || !deck || page.free || tool === 'pencil' || (target instanceof Element && target.closest('video,button,.slide-video'))) return false;
    go(pageIndex + 1); return true;
  };
  const swipe = useRef<{ x: number; y: number } | null>(null);

  /* ---------------------------------------------------------------- keyboard */
  const actions = useRef({ present, stopPresenting, presentKey, undo, addMedia }); actions.current = { present, stopPresenting, presentKey, undo, addMedia };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const command = e.ctrlKey || e.metaKey, letter = e.key.toLowerCase();
      if (command && letter === 's') { e.preventDefault(); void flushRef.current(); return; }
      if (command && (letter === 'z' || letter === 'y')) { e.preventDefault(); if (e.shiftKey || letter === 'y') redo(); else undo(); return; }
      if (presenting && deck) { if (presentKey(e)) { e.preventDefault(); e.stopPropagation(); } return; }
      if (e.key === 'Escape') { setPresenting(false); setEditingFullscreen(false); setControlsHidden(false); setEditing(null); setTool('select'); return; }
      if (presenting) { if (e.code === 'Space' && tool !== 'pencil') e.preventDefault(); return; }
      const inControls = e.target instanceof Element && !!e.target.closest('button,input,.slides-filmstrip');
      if (command && letter === 'd') { e.preventDefault(); if (selected.length) duplicate(); else copyPage(page.id); return; }
      if (command && letter === 'a') { e.preventDefault(); selectAll(); return; }
      if (command && ['b', 'i', 'u'].includes(letter) && selected.some(n => n.data.kind === 'text')) { e.preventDefault(); const style = ({ b: 'bold', i: 'italic', u: 'underline' } as const)[letter as 'b']; patch({ [style]: !selected[0].data[style] }); return; }
      if (command && (letter === '0' || e.code === 'Digit0')) { e.preventDefault(); showPage(); return; }
      if (command && e.key === 'Enter') { e.preventDefault(); present({ fromStart: e.shiftKey }); return; }
      if (command || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (selected.length) remove(); else if (e.target instanceof Element && e.target.closest('.slides-thumb-view') && !page.free) deletePage(page.id); return; }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (arrow && !inControls && selected.length) { e.preventDefault(); e.stopPropagation(); const step = e.shiftKey ? 10 : 1; nudge(arrow[0] * step, arrow[1] * step); return; }
      if (e.key === 'PageDown' || e.key === 'PageUp') { const next = pages[pageIndex + (e.key === 'PageDown' ? 1 : -1)]; if (next) { e.preventDefault(); goTo(next.id); } return; }
      if (e.key === 'Enter' && !inControls && selected.length === 1 && selected[0].data.kind === 'text' && !selected[0].data.locked) { e.preventDefault(); checkpoint(); setEditing(selected[0].id); return; }
      if (letter === 't' && !inControls) { e.preventDefault(); addText(); return; }
      if (e.code === 'Space' && tool !== 'pencil' && !inControls) e.preventDefault();
    };
    const skip = (e: ClipboardEvent) => presenting || typing(e.target) || !!editing;
    const copy = (e: ClipboardEvent) => {
      if (skip(e) || !selected.length || window.getSelection()?.toString()) return;
      e.preventDefault();
      e.clipboardData?.setData(COPY_TYPE, JSON.stringify(cleanNodes(selected).map(n => ({ position: n.position, style: nodeSize(n), zIndex: n.zIndex, data: { ...n.data, storagePath: undefined, page: undefined } }))));
      e.clipboardData?.setData('text/plain', selected.map(n => n.data.text).filter(Boolean).join('\n\n') || ' ');
      if (e.type === 'cut') remove();
    };
    const pasted = (e: ClipboardEvent) => {
      if (skip(e) || !e.clipboardData) return;
      const copied = e.clipboardData.getData(COPY_TYPE), text = e.clipboardData.getData('text/plain').trim(), files = Array.from(e.clipboardData.files);
      if (copied) { e.preventDefault(); paste(parseCopiedNodes(copied)); return; }
      if (files.length) { e.preventDefault(); void upload(files); return; }
      if (!text) return;
      e.preventDefault();
      const fontSize = Math.round((text.length > 220 ? 20 : 28) * inset), width = 640 * inset, padding = Math.round(8 * inset);
      const lines = text.slice(0, 5000).split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length * fontSize * .56 / (width - padding * 2))), 0);
      add({ kind: 'text', text: text.slice(0, 5000), fontSize, padding, background: 'transparent', ...(page.free ? { color: '#f4f4f5' } : paint(theme, 'text')) }, width, Math.ceil(lines * fontSize * 1.3 + padding * 2));
    };
    window.addEventListener('keydown', key, true); window.addEventListener('copy', copy); window.addEventListener('cut', copy); window.addEventListener('paste', pasted);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('copy', copy); window.removeEventListener('cut', copy); window.removeEventListener('paste', pasted); };
  });

  /* ----------------------------------------------------------------- canvas */
  const onNodesChange = (changes: NodeChange<SlideNodeType>[]) => {
    let next = changes;
    const moves = dragging.current && !freeMove.current ? changes.flatMap(c => c.type === 'position' && c.position ? [c] : []) : [];
    if (moves.length) {
      const moving = new Map(moves.map(c => [c.id, c.position!]));
      const box = boundsOf(pageNodes.filter(n => moving.has(n.id)).map(n => ({ ...n, position: moving.get(n.id)! })));
      const others = pageNodes.filter(n => !moving.has(n.id) && !n.data.rotation).slice(0, 200).map(n => ({ ...n.position, ...nodeSize(n) }));
      if (!page.free) others.unshift({ x: 0, y: 0, width: page.width, height: page.height });
      if (box) {
        const snapped = snapBox(box, others, 6 / flow.getZoom());
        setGuides(moves[0].dragging ? snapped.guides : []);
        next = changes.map(c => c.type === 'position' && c.position ? { ...c, position: { x: c.position.x + snapped.delta.x, y: c.position.y + snapped.delta.y } } : c);
      }
    } else if (guides.length) setGuides([]);
    setNodes(ns => applyNodeChanges(next, ns));
  };
  const startDrag = () => { dragging.current = true; checkpoint(); };
  const endDrag = () => { dragging.current = false; setGuides([]); };
  const point = (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  const inkRef = useRef<{ x: number; y: number }[]>([]);
  const showPanels = !presenting && !controlsHidden;
  const showInspector = showPanels && (inspector === 'auto' ? (!narrow && !page.free) || selected.length > 0 : inspector === 'open');
  const logoMatches = MIND_ICONS.filter(icon => icon.id !== 'none' && icon.label.toLocaleLowerCase('pt-BR').includes(logoQuery.toLocaleLowerCase('pt-BR')));
  const locked = presenting && deck && !page.free;
  const zoomed = Math.min(stageSize.width / page.width, stageSize.height / page.height);
  const elementName = (n: SlideNodeType) => n.data.name || n.data.text || (n.data.kind === 'shape' ? SHAPE_LABELS[n.data.shape ?? 'rect'] : n.data.kind === 'drawing' ? 'Desenho' : 'Elemento');
  const menu = (icon: ReactNode, label: string, action: () => void, disabled = false) => <DropdownMenuItem disabled={disabled} onSelect={action}>{icon}{label}</DropdownMenuItem>;

  const content = <div ref={root} className={`slides-editor ${fullscreen ? 'is-fullscreen' : ''} ${presenting ? 'is-presenting' : ''} ${deck ? 'is-deck' : ''} ${locked ? 'is-locked' : ''} ${presenting && deck && !barVisible ? 'is-idle' : ''} ${laser ? 'has-laser' : ''}`} data-testid="slides-editor">
    {!presenting && <header className="slides-header">
      <IconButton label="Voltar aos slides" disabled={uploading} onClick={async () => { if (await flush()) onBack(); }}><ArrowLeft /></IconButton>
      <input aria-label="Título da apresentação" maxLength={140} value={title} onChange={e => setTitle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none" />
      <span role="status" className="slides-save-status text-xs text-muted-foreground">{uploading ? 'Enviando arquivo…' : status}</span>
      <IconButton label="Salvar agora" onClick={() => void flush()}><Save /></IconButton>
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" className="slides-header-button" aria-label="Exportar" aria-busy={exporting}><Download /><span>Exportar</span></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="slides-toolbar-dropdown z-[120]">
          {menu(<FileText />, 'PDF', () => void runExport('pdf', title, data))}
          {menu(<Presentation />, 'PowerPoint (.pptx)', () => void runExport('pptx', title, data))}
          {deck && menu(<Images />, 'Imagens de todos os slides', () => void runExport('png', title, data))}
          {menu(<ImageIcon />, deck ? 'Imagem deste slide' : 'Imagem do painel', () => void runExport('png-one', title, data, pageIndex))}
          <DropdownMenuSeparator />{menu(<FileJson />, 'Cópia para importar depois', () => void runExport('json', title, data))}
        </DropdownMenuContent></DropdownMenu>
      <span className="slides-present"><button type="button" aria-label="Apresentar" onClick={() => present()}><Play aria-hidden="true" /><span>Apresentar</span></button>
        {deck && <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" aria-label="Opções de apresentação"><ChevronDown /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="slides-toolbar-dropdown z-[120]">
            {menu(<Play />, 'Desde o início', () => present({ fromStart: true }))}
            {menu(<SquarePen />, 'A partir deste slide', () => present())}
            {menu(<MonitorUp />, 'Com tela do apresentador', () => present({ fromStart: true, withSpeaker: true }))}
          </DropdownMenuContent></DropdownMenu>}</span>
    </header>}
    {showPanels && <div className="slides-quickbar">
      <LayoutMenu size={slideSize} theme={theme} onPick={addPage}><button type="button"><Plus />Slide</button></LayoutMenu>
      <span className="slides-toolbar-divider" />
      <button onClick={addText}><Type />Texto</button>
      <button disabled={uploading} onClick={() => { replacing.current = null; imageInput.current?.click(); }}><ImagePlus />Imagem</button>
      <button disabled={uploading} onClick={() => videoInput.current?.click()}><Video />Vídeo</button>
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button"><Square />Formas</button></DropdownMenuTrigger>
        <DropdownMenuContent className="slides-toolbar-dropdown slides-shape-menu z-[120]">{SHAPES.map(shape => <DropdownMenuItem key={shape.id} aria-label={SHAPE_LABELS[shape.id]} title={SHAPE_LABELS[shape.id]} onSelect={() => addShape(shape)}>
          <span><ShapeContent width={30} height={shape.height < 40 ? 14 : 28} data={{ kind: 'shape', shape: shape.id, color: '#c8cedd', background: '#c8cedd', fontSize: 12, strokeWidth: shape.height < 40 ? 2.5 : 0, radius: 5 }} /></span></DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
      <button onClick={() => { setLogoQuery(''); setLogosOpen(true); }}><Shapes />Logos</button>
      <span className="slides-toolbar-divider" />
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button"><LayoutGrid />Organizar</button></DropdownMenuTrigger>
        <DropdownMenuContent className="slides-toolbar-dropdown z-[120]">
          {([['row', 'Organizar em linha'], ['column', 'Organizar em coluna'], ['grid', 'Organizar em grade']] as const).map(([mode, label]) => <DropdownMenuItem key={mode} disabled={(selected.length || pageNodes.length) < 2} onSelect={() => arrange(mode)}>{label}</DropdownMenuItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={selectAll}>Selecionar todos</DropdownMenuItem>
          <DropdownMenuItem onSelect={showPage}>{page.free ? 'Enquadrar todos' : 'Ver o slide inteiro'}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="slides-quickbar-end">
        <button type="button" aria-pressed={sidebar === 'elements'} onClick={() => setSidebar(s => s === 'elements' ? 'slides' : 'elements')}><Layers />Elementos <span>{pageNodes.length}</span></button>
        <button type="button" aria-pressed={showInspector} aria-label="Propriedades" title="Propriedades" onClick={() => setInspector(showInspector ? 'closed' : 'open')}><PanelRight /></button>
      </span>
    </div>}

    <div className="slides-workspace">
      {showPanels && sidebar === 'slides' && <Filmstrip pages={pages} nodes={nodes} settings={settings} currentId={page.id} size={slideSize} onSelect={goTo} onAdd={addPage} onDuplicate={copyPage} onRemove={deletePage} onMove={reorder} onConvert={convertBoard} />}
      {showPanels && sidebar === 'elements' && <aside className="slides-elements" aria-label="Elementos do slide">
        <div className="slides-elements-heading"><strong>Elementos</strong><IconButton label="Fechar elementos" onClick={() => setSidebar('slides')}><X /></IconButton></div>
        <input aria-label="Buscar elementos" placeholder="Buscar elementos…" value={elementQuery} onChange={e => setElementQuery(e.target.value)} />
        <div className="slides-element-list">{[...pageNodes].sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0)).filter(n => elementName(n).toLocaleLowerCase('pt-BR').includes(elementQuery.toLocaleLowerCase('pt-BR'))).map(n => <button key={n.id} aria-pressed={!!n.selected} onClick={e => { setEditing(null); setTool('select'); setNodes(ns => ns.map(item => ({ ...item, selected: item.id === n.id ? (e.shiftKey ? !item.selected : true) : (e.shiftKey ? item.selected : false) }))); }} onDoubleClick={() => focus(n)}>
          <span className="slides-element-icon">{n.data.kind === 'logo' ? <BrandIcon name={n.data.icon} /> : n.data.kind === 'text' ? <Type /> : n.data.kind === 'video' ? <Video /> : n.data.kind === 'drawing' ? <Pencil /> : n.data.kind === 'shape' ? <Square /> : <ImagePlus />}</span>
          <span>{elementName(n)}</span>{n.data.locked && <Lock className="slides-element-lock" aria-label="Bloqueado" />}
        </button>)}</div>
        <p>{pageNodes.length ? 'Os de cima ficam na frente. Shift + clique seleciona vários; duplo clique aproxima.' : 'Adicione seu primeiro elemento na barra acima.'}</p>
      </aside>}
      <div ref={stage} className="slides-stage" onDragOver={e => { if (!presenting && e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={e => { if (!presenting && e.dataTransfer.files.length) { e.preventDefault(); void upload(e.dataTransfer.files); } }}
        onPointerMoveCapture={e => { freeMove.current = e.altKey; }}
        onPointerDownCapture={e => { swipe.current = locked && e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : null; }}
        onPointerUpCapture={e => { const start = swipe.current; swipe.current = null; if (!start || tool === 'pencil') return; const dx = e.clientX - start.x; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - start.y) * 1.5) go(pageIndex + (dx < 0 ? 1 : -1)); }}>
        <ReactFlow<SlideNodeType> nodes={flowNodes} edges={[]} nodeTypes={nodeTypes}
          fitView={fitOnOpen && page.free} fitViewOptions={{ padding: .15, maxZoom: 1 }} defaultViewport={initial.data.viewport} minZoom={.05} maxZoom={5}
          onInit={() => { if (!page.free) fitRef.current(); }}
          onNodesChange={onNodesChange}
          onNodeDragStart={startDrag} onSelectionDragStart={startDrag} onNodeDragStop={endDrag} onSelectionDragStop={endDrag}
          onMoveStart={event => { if (event) autoFit.current = false; }}
          onMoveEnd={(_, v: Viewport) => { if (page.free && !presenting) setViewport(v); }}
          nodesDraggable={!presenting && tool === 'select'} nodesConnectable={false} nodesFocusable={!presenting}
          elementsSelectable={!presenting && (tool === 'select' || tool === 'eraser')} elevateNodesOnSelect={false}
          panOnDrag={locked ? false : tool === 'hand' || presenting ? true : [1, 2]}
          selectionOnDrag={!presenting && tool === 'select'} panActivationKeyCode={locked ? null : 'Space'}
          zoomOnScroll={!locked} zoomOnPinch={!locked} zoomOnDoubleClick={false} deleteKeyCode={null} proOptions={{ hideAttribution: false }}
          onPaneClick={e => {
            if (advance(e.target)) return;
            // The first click on the background only finishes what is in progress.
            const busy = !!editing || nodesRef.current.some(n => n.selected);
            setEditing(null);
            if (page.free && !busy && !(presenting && deck)) setControlsHidden(hidden => !hidden);
          }}
          onNodeClick={(e, n) => {
            if (tool === 'eraser') { change(ns => ns.filter(item => item.id !== n.id)); return; }
            const url = presenting && n.data.href && safeMediaUrl(n.data.href);
            if (url) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
            advance(e.target);
          }}
          onNodeDoubleClick={(_, n) => { if (locked) return; if (presenting || !['text', 'image'].includes(n.data.kind)) focus(n); }}
          style={{ backgroundColor: page.free ? settings.background : presenting ? background : undefined }} className={page.free ? 'bg-background' : 'slides-pasteboard'} aria-label="Painel livre de slides">
          {page.free && settings.showGrid !== false && <Background color={settings.background && isLight(settings.background) ? 'hsl(0 0% 78%)' : 'hsl(0 0% 15%)'} gap={26} size={1} />}
          <ViewportPortal>
            {!page.free && <div className="slides-paper" style={{ width: page.width, height: page.height, background }}>{settings.showNumbers && <SlideNumber value={pageIndex + 1} color={theme.muted} height={page.height} />}</div>}
            {!page.free && !presenting && <div className="slides-outside" style={{ width: page.width, height: page.height }} />}
            {guides.map((guide, i) => <div key={i} className="slides-guide" style={guide.axis === 'x' ? { left: guide.at, top: guide.from, height: guide.to - guide.from, borderLeftWidth: 1 / flow.getZoom() } : { top: guide.at, left: guide.from, width: guide.to - guide.from, borderTopWidth: 1 / flow.getZoom() }} />)}
          </ViewportPortal>
          {tool === 'pencil' && <svg className="slides-ink" width="100%" height="100%" aria-label="Área para desenhar"
            onPointerDown={e => { if (e.button !== 0 || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); inkRef.current = [point(e)]; setInk(inkRef.current); }}
            onPointerMove={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; inkRef.current = [...inkRef.current, point(e)]; setInk(inkRef.current); }}
            onPointerUp={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; e.currentTarget.releasePointerCapture(e.pointerId); if (inkRef.current.length) { const node = drawingNode(inkRef.current, color, penWidth); const zIndex = Math.max(0, ...pageNodes.map(n => n.zIndex || 0)) + 1; change(ns => [...ns, { ...node, zIndex, data: { ...node.data, ...(!page.free && { page: page.id }) } }]); } inkRef.current = []; setInk([]); }}
            onPointerCancel={() => { inkRef.current = []; setInk([]); }}>
            <g transform={`translate(${flow.getViewport().x},${flow.getViewport().y}) scale(${flow.getViewport().zoom})`}><polyline points={ink.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round" /></g>
          </svg>}
          {!pageNodes.length && !presenting && page.free && <Panel position="top-center"><div className="pointer-events-none mt-16 text-center text-muted-foreground"><p className="text-xl font-semibold text-foreground">Uma tela. Todas as suas ideias.</p><p className="mt-2 text-sm">Use a barra acima para adicionar textos, imagens e vídeos.</p><p className="mt-1 text-xs">Arraste arquivos para cá ou comece com um texto.</p></div></Panel>}
          {!controlsHidden && tool === 'pencil' && <Panel position={fullscreen ? 'top-center' : 'top-right'}><div className="slides-properties"><input type="color" aria-label="Cor do lápis" value={color} onChange={e => setColor(e.target.value)} /><label>Traço <input type="number" aria-label="Espessura do lápis" min={1} max={24} value={penWidth} onChange={e => setPenWidth(Math.max(1, Math.min(24, +e.target.value || 1)))} /></label></div></Panel>}
          {showPanels && page.free && <Panel position="bottom-left"><p className="slides-help">Roda do mouse: zoom · Espaço + arrastar: mover<br />Clique no fundo: esconder ou mostrar controles</p></Panel>}
          {!(presenting && deck) && <Panel position="bottom-right"><div className="slides-tools">
            {!controlsHidden && <>
              {!presenting && <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild><button type="button" className="slides-tool" title="Adicionar conteúdo" aria-label="Adicionar conteúdo"><Plus /></button></DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end" sideOffset={10} className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
                  {menu(<Type />, 'Adicionar texto', addText)}
                  {menu(<Shapes />, 'Adicionar logos', () => { setLogoQuery(''); setLogosOpen(true); })}
                  {menu(<ImagePlus />, 'Adicionar imagens', () => { replacing.current = null; imageInput.current?.click(); }, uploading)}
                  {menu(<Video />, 'Adicionar vídeos', () => videoInput.current?.click(), uploading)}
                  {menu(<Link2 />, 'Adicionar mídia por link', () => { setLink(''); setLinkKind('image'); })}
                </DropdownMenuContent>
              </DropdownMenu>}
              {!presenting && <IconButton label="Selecionar e mover objetos" active={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 /></IconButton>}
              <IconButton label="Mover painel" active={tool === 'hand'} onClick={() => setTool('hand')}><Hand /></IconButton>
              <IconButton label="Lápis" active={tool === 'pencil'} onClick={() => setTool(t => t === 'pencil' ? (presenting ? 'hand' : 'select') : 'pencil')}><Pencil /></IconButton>
              {!presenting && <IconButton label="Alinhar todos ao centro" disabled={!pageNodes.length} onClick={alignCollection}><AlignCenter /></IconButton>}
              <span className="slides-toolbar-divider" aria-hidden="true" />
              <IconButton label="Desfazer" disabled={!history.current.length} onClick={undo}><Undo2 /></IconButton>
              <IconButton label="Refazer" disabled={!future.current.length} onClick={redo}><Redo2 /></IconButton>
              <span className="slides-toolbar-divider" aria-hidden="true" />
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild><button type="button" className="slides-tool" title="Mais opções" aria-label="Mais opções"><MoreHorizontal /></button></DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end" sideOffset={10} className="slides-toolbar-dropdown z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
                  {menu(<Plus />, 'Aumentar zoom', () => { autoFit.current = false; void flow.zoomIn({ duration }); })}
                  {menu(<Minus />, 'Diminuir zoom', () => { autoFit.current = false; void flow.zoomOut({ duration }); })}
                  {menu(<Scan />, page.free ? 'Ver todo o painel' : 'Ver o slide inteiro', showPage)}
                  {!presenting && <><DropdownMenuSeparator />
                    {menu(<ArrowUpDown />, 'Centralizar na vertical', () => centerCollection('vertical'), !pageNodes.length)}
                    {menu(<ArrowLeftRight />, 'Centralizar na horizontal', () => centerCollection('horizontal'), !pageNodes.length)}
                    <DropdownMenuSeparator />
                    {menu(<Eraser />, 'Borracha: remover objeto', () => setTool('eraser'))}
                    {menu(<HelpCircle />, 'Atalhos e ajuda', () => setHelp(true))}</>}
                </DropdownMenuContent>
              </DropdownMenu>
              <IconButton label={presenting ? 'Sair da apresentação' : editingFullscreen ? 'Sair da edição em tela cheia' : 'Editar em tela cheia'} onClick={() => { setControlsHidden(false); setEditingFullscreen(!fullscreen); if (presenting) stopPresenting(); }}>{fullscreen ? <Minimize2 /> : <Maximize2 />}</IconButton>
            </>}
            <IconButton label="Editar slide" active={!presenting && !controlsHidden && tool === 'select'} onClick={() => { if (presenting) setEditingFullscreen(true); setPresenting(false); setControlsHidden(false); setTool('select'); }}><SquarePen /></IconButton>
          </div></Panel>}
        </ReactFlow>
        {locked && stageSize.width > 0 && <div className="slides-mask" aria-hidden="true" style={{ width: page.width * zoomed, height: page.height * zoomed }} />}
        {presenting && deck && blackout && <div className="slides-blackout" onClick={() => setBlackout(false)} />}
        {presenting && deck && overview && <Overview pages={pages} nodes={nodes} settings={settings} index={pageIndex} go={go} />}
        {presenting && laser && <div ref={laserDot} className="slides-laser" aria-hidden="true" />}
        {presenting && deck && <PresenterBar total={pages.length} index={pageIndex} go={go} laser={laser} setLaser={setLaser} pencil={tool === 'pencil'} setPencil={on => setTool(on ? 'pencil' : 'hand')} undo={undo} redo={redo} canUndo={!!history.current.length} canRedo={!!future.current.length} overview={overview} setOverview={setOverview} speaker={!!speaker} openSpeaker={openSpeaker} edit={() => { stopPresenting(); setEditingFullscreen(true); }} exit={stopPresenting} />}
      </div>
      {showInspector && <Inspector floating={page.free && !narrow} selected={selected} page={page} background={background} settings={settings} checkpoint={checkpoint} patch={patch} setTextSize={setTextSize} move={move} align={align} distribute={distribute} layer={layer} editText={id => { checkpoint(); setEditing(id); }} chooseImage={chooseImage} focus={focus} duplicate={duplicate} remove={remove} patchPage={patchPage} patchSettings={patchSettings} chooseTheme={chooseTheme} backgroundEverywhere={() => { checkpoint(); setPages(ps => ps.map(p => p.free ? p : { ...p, background: page.background })); }} />}
    </div>
    {speaker && presenting && <SpeakerWindow win={speaker} pages={pages} nodes={nodes} settings={settings} index={pageIndex} go={go} onKey={speakerKey} onClose={closeSpeaker} />}
    <input hidden multiple ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={e => { void upload(e.target.files && Array.from(e.target.files)); e.target.value = ''; }} />
    <input hidden multiple ref={videoInput} type="file" accept="video/mp4,video/webm,video/ogg,video/quicktime" onChange={e => { void upload(e.target.files && Array.from(e.target.files)); e.target.value = ''; }} />
    <Dialog open={logosOpen} onOpenChange={setLogosOpen}><DialogContent><DialogHeader><DialogTitle>Logos de redes e aplicativos</DialogTitle></DialogHeader>
      <DialogDescription>Escolha um logo. Depois, ajuste a cor e o tamanho no slide.</DialogDescription>
      <input autoFocus aria-label="Buscar logos" placeholder="Buscar Instagram, Telegram…" className="rounded-lg border border-border bg-secondary p-3 text-sm" value={logoQuery} onChange={e => setLogoQuery(e.target.value)} />
      <div className="slides-logo-grid">{logoMatches.map(icon => <button key={icon.id} onClick={() => addLogo(icon)}><BrandIcon name={icon.id} /><span>{icon.label}</span></button>)}</div>
      {!logoMatches.length && <p className="text-sm text-muted-foreground">Nenhum logo encontrado.</p>}
    </DialogContent></Dialog>
    <Dialog open={!!linkKind} onOpenChange={open => { if (!open) setLinkKind(null); }}><DialogContent><DialogHeader><DialogTitle>Adicionar mídia por link</DialogTitle></DialogHeader><DialogDescription>Use o endereço direto de uma imagem ou vídeo. Links de páginas do YouTube e Instagram não são arquivos de vídeo.</DialogDescription><select className="rounded border border-border bg-secondary p-2" aria-label="Tipo de mídia" value={linkKind || 'image'} onChange={e => setLinkKind(e.target.value as 'image' | 'video')}><option value="image">Imagem</option><option value="video">Vídeo</option></select><input aria-label="Endereço da mídia" placeholder="https://…" className="rounded border border-border bg-secondary p-2" value={link} onChange={e => setLink(e.target.value)} /><button className="rounded bg-primary p-2 text-primary-foreground" onClick={() => { const url = safeMediaUrl(link); if (!url) return toast.error('Informe um endereço http ou https válido.'); addMedia(linkKind!, url, 'Mídia por link'); setLinkKind(null); }}>Adicionar</button></DialogContent></Dialog>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent><DialogHeader><DialogTitle>Atalhos e ajuda</DialogTitle></DialogHeader><DialogDescription>Tudo é salvo automaticamente enquanto você edita.</DialogDescription>
      <div className="slides-shortcuts">{HELP.map(group => <section key={group.title}><h3>{group.title}</h3><dl>{group.items.map(([keys, text]) => <div key={keys}><dt>{keys}</dt><dd>{text}</dd></div>)}</dl></section>)}</div></DialogContent></Dialog>
  </div>;
  void historyVersion;
  return <SlideContext.Provider value={{ mediaSize, presenting, editing, edit: setEditing, checkpoint: () => checkpoint(), grow, chooseImage, patch: (id, text) => setNodes(ns => ns.map(n => n.id === id ? { ...n, data: { ...n.data, text } } : n)) }}><div ref={placeholder} />{createPortal(content, portalHost)}</SlideContext.Provider>;
}
const HELP: { title: string; items: [string, string][] }[] = [
  { title: 'Editar', items: [['T', 'Novo texto'], ['Dois cliques ou Enter', 'Editar o texto selecionado'], ['Ctrl + C, X, V', 'Copiar, recortar e colar, até imagens de fora'], ['Ctrl + D', 'Duplicar a seleção ou o slide'], ['Ctrl + B, I, U', 'Negrito, itálico e sublinhado'], ['Setas', 'Mover 1 ponto (com Shift, 10)'], ['Alt ao arrastar', 'Mover sem encaixar nas guias'], ['Ctrl + Z', 'Desfazer (com Shift, refazer)']] },
  { title: 'Navegar', items: [['Page Up e Page Down', 'Trocar de slide'], ['Roda do mouse', 'Aproximar e afastar'], ['Espaço + arrastar', 'Mover a tela'], ['Ctrl + 0', 'Ver o slide inteiro']] },
  { title: 'Apresentar', items: [['Ctrl + Enter', 'Apresentar daqui (com Shift, do início)'], ['Setas, espaço ou clique', 'Avançar e voltar'], ['G', 'Ver todos os slides'], ['L', 'Apontador laser'], ['B', 'Escurecer a tela'], ['Esc', 'Sair']] },
];
// Keep one portal host stable so entering presentation never remounts the canvas or interrupts videos.

export function SlidesEditor(props: Props) { return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>; }
