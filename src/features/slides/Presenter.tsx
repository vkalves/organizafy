import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, LayoutGrid, MonitorUp, MousePointer2, Pencil, Redo2, SquarePen, Undo2, X } from 'lucide-react';
import { IconButton } from './controls';
import { SlidePreview } from './SlidePreview';
import { pageBackground } from './theme';
import { nodesOn, type SlideNode, type SlidePage, type SlideSettings } from './types';

type Deck = { pages: SlidePage[]; nodes: SlideNode[]; settings: SlideSettings; index: number; go: (index: number) => void };

export function PresenterBar({ total, index, go, laser, setLaser, pencil, setPencil, undo, redo, canUndo, canRedo, overview, setOverview, speaker, openSpeaker, edit, exit, children }: { total: number; index: number; go: (index: number) => void; laser: boolean; setLaser: (on: boolean) => void; pencil: boolean; setPencil: (on: boolean) => void; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; overview: boolean; setOverview: (on: boolean) => void; speaker: boolean; openSpeaker: () => void; edit: () => void; exit: () => void; children?: ReactNode }) {
  return <div className="slides-tools slides-presenter-bar" role="toolbar" aria-label="Controles da apresentação">
    <IconButton label="Slide anterior" disabled={!index} onClick={() => go(index - 1)}><ChevronLeft /></IconButton>
    <span className="slides-counter" aria-live="polite">{index + 1} / {total}</span>
    <IconButton label="Próximo slide" disabled={index >= total - 1} onClick={() => go(index + 1)}><ChevronRight /></IconButton>
    <span className="slides-toolbar-divider" aria-hidden="true" />
    <IconButton label="Ver todos os slides (G)" active={overview} onClick={() => setOverview(!overview)}><LayoutGrid /></IconButton>
    <IconButton label="Apontador laser (L)" active={laser} onClick={() => setLaser(!laser)}><MousePointer2 /></IconButton>
    <IconButton label="Desenhar no slide" active={pencil} onClick={() => setPencil(!pencil)}><Pencil /></IconButton>
    {pencil && <><IconButton label="Desfazer" disabled={!canUndo} onClick={undo}><Undo2 /></IconButton><IconButton label="Refazer" disabled={!canRedo} onClick={redo}><Redo2 /></IconButton></>}
    <IconButton label="Tela do apresentador" active={speaker} onClick={openSpeaker}><MonitorUp /></IconButton>
    {children}
    <span className="slides-toolbar-divider" aria-hidden="true" />
    <IconButton label="Editar slide" onClick={edit}><SquarePen /></IconButton>
    <IconButton label="Sair da apresentação" onClick={exit}><X /></IconButton>
  </div>;
}

export function Overview({ pages, nodes, settings, index, go }: Deck) {
  return <div className="slides-overview" role="group" aria-label="Todos os slides">{pages.map((page, i) => <button key={page.id} type="button" autoFocus={i === index} aria-current={i === index} aria-label={`Ir para o slide ${i + 1}`} onClick={() => go(i)}>
    <SlidePreview page={page} nodes={nodesOn(nodes, page.id)} background={pageBackground(page, settings)} className="slides-overview-drawing" /><span>{i + 1}</span>
  </button>)}</div>;
}

const clock = (ms: number) => { const total = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(total / 3600); return `${h ? `${h}:` : ''}${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`; };
const SPEAKER_CSS = `
@font-face{font-family:Inter;src:url(${typeof location === 'undefined' ? '' : location.origin}/hotfy/inter.woff2) format('woff2');font-weight:100 900}
@font-face{font-family:Sora;src:url(${typeof location === 'undefined' ? '' : location.origin}/hotfy/sora.woff2) format('woff2');font-weight:100 800}
*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#f3f5fa;font:15px/1.5 Inter,system-ui,sans-serif}
.speaker{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);gap:18px 22px;height:100vh;padding:18px 22px}
.speaker header{grid-column:1/-1;display:flex;align-items:center;gap:10px}.speaker header strong{font-size:26px;font-variant-numeric:tabular-nums;margin-right:4px}
.speaker header span{color:#9aa1b5;font-variant-numeric:tabular-nums}.speaker header .space{flex:1}
.speaker button{height:38px;padding:0 14px;border:1px solid #2c2c36;border-radius:9px;background:#17171e;color:inherit;font:inherit;cursor:pointer}.speaker button:hover{background:#22222c}.speaker button:disabled{opacity:.4;cursor:default}
.speaker section{min-height:0;display:flex;flex-direction:column;gap:14px}.speaker h2{margin:0;font-size:13px;font-weight:500;color:#9aa1b5}
.speaker svg.view{width:100%;height:auto;max-height:62vh;border-radius:8px;outline:1px solid #2c2c36}.speaker .next svg.view{max-height:32vh}
.speaker .notes{flex:1;overflow:auto;white-space:pre-wrap;font-size:20px;line-height:1.55}.speaker .empty{color:#767d90;font-size:15px}.speaker .end{display:grid;place-items:center;height:120px;border:1px dashed #2c2c36;border-radius:8px;color:#9aa1b5}
@media(max-width:700px){.speaker{grid-template-columns:minmax(0,1fr);grid-template-rows:auto;height:auto}}`;

/** Notes, next slide and timer in a second window, for the presenter's own screen. */
export function SpeakerWindow({ win, pages, nodes, settings, index, go, onKey, onClose }: Deck & { win: Window; onKey: (e: KeyboardEvent) => void; onClose: () => void }) {
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const root = useMemo(() => win.document.createElement('div'), [win]);
  useEffect(() => {
    win.document.title = 'Tela do apresentador';
    win.document.documentElement.lang = 'pt-BR';
    win.document.body.replaceChildren(root);
    win.addEventListener('pagehide', onClose);
    const timer = window.setInterval(() => { setNow(Date.now()); if (win.closed) onClose(); }, 500);
    return () => { clearInterval(timer); win.removeEventListener('pagehide', onClose); };
  }, [win, root, onClose]);
  useEffect(() => { win.addEventListener('keydown', onKey); return () => win.removeEventListener('keydown', onKey); }, [win, onKey]);
  const page = pages[index], next = pages[index + 1];
  const view = (p: SlidePage) => <SlidePreview page={p} nodes={nodesOn(nodes, p.id)} background={pageBackground(p, settings)} className="view" />;
  return createPortal(<><style>{SPEAKER_CSS}</style><div className="speaker">
    <header><strong>{clock(now - started)}</strong><button onClick={() => { setStarted(Date.now()); setNow(Date.now()); }}>Zerar tempo</button><span className="space" /><span>{new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span><span>Slide {index + 1} de {pages.length}</span><button disabled={!index} onClick={() => go(index - 1)}>Anterior</button><button disabled={!next} onClick={() => go(index + 1)}>Próximo</button></header>
    <section>{view(page)}<h2>Anotações</h2><div className={page.notes ? 'notes' : 'notes empty'}>{page.notes || 'Este slide não tem anotações.'}</div></section>
    <section className="next"><h2>A seguir</h2>{next ? view(next) : <div className="end">Último slide</div>}</section>
  </div></>, root);
}
