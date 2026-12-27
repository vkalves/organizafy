import { useMemo, useState } from 'react';
import { ClipboardCopy } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { createFromTemplate, FORMATS, TEMPLATES, type FormatId, type TemplateId } from './layouts';
import { AI_PROMPT, OUTLINE_EXAMPLE, parseOutline } from './outline';
import { SlidePreview } from './SlidePreview';
import { FONTS, pageBackground, THEMES } from './theme';
import { nodesOn, pagesOf, type SlideData } from './types';
import './slides.css';

type Props = { open: boolean; start: 'template' | 'text'; busy: boolean; onClose: () => void; onCreate: (title: string, data: SlideData) => void };

export function NewDeckDialog({ open, start, busy, onClose, onCreate }: Props) {
  return <Dialog open={open} onOpenChange={value => { if (!value && !busy) onClose(); }}><DialogContent className="max-w-3xl">{open && <Form start={start} busy={busy} onCreate={onCreate} />}</DialogContent></Dialog>;
}
function Form({ start, busy, onCreate }: Pick<Props, 'start' | 'busy' | 'onCreate'>) {
  const [mode, setMode] = useState(start);
  const [template, setTemplate] = useState<TemplateId>('blank');
  const [format, setFormat] = useState<FormatId>('16:9');
  const [theme, setTheme] = useState(THEMES[0].id);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const previews = useMemo(() => TEMPLATES.map(t => { const data = createFromTemplate(t.id, t.id === template ? format : t.format ?? '16:9', theme); return { ...t, data, pages: pagesOf(data).slice(0, 4) }; }), [format, theme, template]);
  const board = mode === 'template' && template === 'board';
  const submit = () => {
    setError('');
    const chosen = TEMPLATES.find(t => t.id === template)!;
    if (mode === 'template') { onCreate(title.trim() || (template === 'blank' ? 'Nova apresentação' : chosen.label), createFromTemplate(template, format, theme)); return; }
    try { const size = FORMATS.find(f => f.id === format)!; const result = parseOutline(text, size, theme); onCreate(title.trim() || result.title, result.data); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível ler esse texto.'); }
  };
  return <>
    <DialogHeader><DialogTitle>Nova apresentação</DialogTitle><DialogDescription>{mode === 'template' ? 'Escolha um ponto de partida. Dá para mudar tudo depois.' : 'Cole um texto com títulos e tópicos. Cada título vira um slide.'}</DialogDescription></DialogHeader>
    <div className="slides-tabs" role="tablist" aria-label="Como começar">{([['template', 'Modelos'], ['text', 'A partir de um texto']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}>{label}</button>)}</div>
    <input aria-label="Nome da apresentação" placeholder="Nome da apresentação" maxLength={140} value={title} onChange={e => setTitle(e.target.value)} className="h-10 rounded-[10px] border border-border bg-secondary px-3 text-sm" />
    {mode === 'template' ? <div className="slides-templates" role="group" aria-label="Modelos">{previews.map(t => <button key={t.id} type="button" aria-pressed={template === t.id} onClick={() => { setTemplate(t.id); if (t.format) setFormat(t.format); else if (TEMPLATES.find(x => x.id === template)?.format) setFormat('16:9'); }}>
      <span className={`slides-template-view ${t.pages.length > 1 ? 'is-grid' : ''} ${t.pages[0].height >= t.pages[0].width ? 'is-tall' : ''}`}>{t.id === 'board' ? <i className="slides-template-board" /> : t.pages.map(page => <SlidePreview key={page.id} page={page} nodes={nodesOn(t.data.nodes, page.id)} background={pageBackground(page, t.data)} className="slides-template-drawing" />)}</span>
      <strong>{t.label}</strong><small>{t.description}</small></button>)}</div>
      : <div className="grid gap-2">
        <textarea aria-label="Texto dos slides" value={text} onChange={e => setText(e.target.value)} placeholder={OUTLINE_EXAMPLE} rows={11} className="slides-outline" />
        <button type="button" className="slides-wide-button justify-self-start px-3 text-xs" onClick={async () => { try { await navigator.clipboard.writeText(AI_PROMPT); toast.success('Pedido copiado. Cole no ChatGPT, troque o tema e traga a resposta para cá.'); } catch { toast.error('Não foi possível copiar. Verifique a permissão do navegador.'); } }}><ClipboardCopy />Copiar pedido pronto para o ChatGPT</button>
      </div>}
    {!board && <div className="slides-new-options">
      <div><h3>Formato</h3><div className="slides-formats" role="group" aria-label="Formato">{FORMATS.map(f => <button key={f.id} type="button" title={f.hint} aria-pressed={format === f.id} onClick={() => setFormat(f.id)}><i style={{ aspectRatio: `${f.width}/${f.height}` }} />{f.label}<small>{f.id}</small></button>)}</div></div>
      <div><h3>Tema</h3><div className="slides-themes slides-themes-row" role="group" aria-label="Tema">{THEMES.map(t => <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}><span aria-hidden="true" style={{ background: t.background, color: t.title, fontFamily: FONTS[t.titleFont].css }}>Aa<i style={{ background: t.accent }} /></span>{t.label}</button>)}</div></div>
    </div>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <div className="slides-new-footer"><button type="button" disabled={busy || (mode === 'text' && !text.trim())} onClick={submit} className="silver-button h-10 rounded-[10px] px-5 text-sm font-medium">{busy ? 'Criando…' : 'Criar apresentação'}</button></div>
  </>;
}
