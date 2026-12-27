import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, AlignVerticalSpaceAround, ArrowDownToLine, Bold, Copy, ImagePlus, Italic, Layers, List, ListOrdered, Lock, LockOpen, Minus, Plus, Scan, Trash2, Type, Underline } from 'lucide-react';
import { IconButton } from './controls';
import type { Edge } from './layout';
import { FONTS, themeOf, THEMES } from './theme';
import { nodeSize, safeMediaUrl, type FontKey, type ShapeKind, type SlideItem, type SlideNode, type SlidePage, type SlideSettings, type SlideTransition } from './types';

export const SHAPE_LABELS: Record<ShapeKind, string> = { rect: 'Retângulo', ellipse: 'Círculo', triangle: 'Triângulo', diamond: 'Losango', star: 'Estrela', line: 'Linha', arrow: 'Seta' };
const KINDS: Record<SlideItem['kind'], string> = { text: 'Texto', image: 'Imagem', video: 'Vídeo', drawing: 'Desenho', logo: 'Logo', shape: 'Forma' };
type Props = {
  /** Over the free panel it floats, so selecting something never shifts the drawing. */
  floating?: boolean;
  selected: SlideNode[]; page: SlidePage; background: string; settings: SlideSettings;
  checkpoint: (tag?: string) => void;
  patch: (data: Partial<SlideItem>, tag?: string) => void;
  setTextSize: (value: number, recordHistory?: boolean) => void;
  move: (box: Partial<{ x: number; y: number; width: number; height: number }>) => void;
  align: (edge: Edge) => void; distribute: (axis: 'x' | 'y') => void; layer: (to: 'front' | 'back') => void;
  editText: (id: string) => void; chooseImage: (id: string) => void; focus: (node: SlideNode) => void; duplicate: () => void; remove: () => void;
  patchPage: (data: Partial<SlidePage>, tag?: string) => void; patchSettings: (data: Partial<SlideSettings>, tag?: string) => void; chooseTheme: (id: string) => void; backgroundEverywhere: () => void;
};
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="slides-inspector-section"><h3>{title}</h3>{children}</section>;
const hex = (value: string | undefined, fallback: string) => value && /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : value && /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map(c => c + c).join('')}` : fallback;

function Color({ label, title, value, fallback = '#18181b', onChange }: { label: string; title: string; value?: string; fallback?: string; onChange: (value: string) => void }) {
  return <label className="slides-color"><span>{title}</span><input type="color" aria-label={label} value={hex(value, fallback)} onChange={e => onChange(e.target.value)} /></label>;
}
function Range({ label, title, value, min, max, step = 1, unit = '', onChange, checkpoint }: { label: string; title: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void; checkpoint: (tag?: string) => void }) {
  return <label className="slides-range"><span>{title}</span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onPointerDown={() => checkpoint()} onKeyDown={() => checkpoint(label)} onChange={e => onChange(+e.target.value)} /><span className="slides-range-value">{Math.round(value * 100) / 100}{unit}</span></label>;
}
/** Commits on Enter or when leaving the field, so half-typed values are never applied. */
function NumberField({ label, title, value, min, onCommit }: { label: string; title: string; value: number; min?: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { const next = Number(draft); if (draft !== null && draft.trim() && Number.isFinite(next) && next !== Math.round(value)) onCommit(Math.max(min ?? -100000, Math.min(20000, next))); setDraft(null); };
  return <label className="slides-number"><span aria-hidden="true">{title}</span><input inputMode="numeric" aria-label={label} value={draft ?? String(Math.round(value))} onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} /></label>;
}
function LinkField({ value, onCommit }: { value?: string; onCommit: (value?: string) => void }) {
  const [draft, setDraft] = useState(value ?? '');
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setDraft(value ?? ''); setInvalid(false); }, [value]);
  const commit = () => {
    const text = draft.trim();
    if (text === (value ?? '')) return;
    const url = safeMediaUrl(/^[\w-]+(\.[\w-]+)+/.test(text) ? `https://${text}` : text);
    if (text && !url) return setInvalid(true);
    setInvalid(false); onCommit(url || undefined);
  };
  return <><input className="slides-field" aria-label="Link do elemento" aria-invalid={invalid} placeholder="https://…" value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />{invalid && <p className="slides-field-error">Use um endereço que comece com http ou https.</p>}</>;
}

export function Inspector(props: Props) {
  const { selected, page, settings, checkpoint, patch } = props;
  const node = selected[0];
  const d = node?.data;
  const box = node && nodeSize(node);
  const many = selected.length > 1;
  const locked = selected.length > 0 && selected.every(n => n.data.locked);
  const texts = selected.every(n => n.data.kind === 'text');
  const kinds = new Set(selected.map(n => n.data.kind));
  const notes = useRef<HTMLTextAreaElement>(null);
  if (!node) return <aside className={`slides-inspector ${props.floating ? 'is-floating' : ''}`} aria-label="Propriedades">
    <header><strong>{page.free ? 'Painel livre' : 'Slide'}</strong></header>
    <Section title="Fundo">
      <div className="slides-row"><Color label="Cor de fundo do slide" title="Cor" value={props.background} fallback="#06060a" onChange={value => page.free ? props.patchSettings({ background: value }, 'background') : props.patchPage({ background: value }, 'background')} />
        {!page.free && page.background && <button type="button" className="slides-text-button" onClick={() => props.patchPage({ background: undefined })}>Usar a do tema</button>}</div>
      {!page.free && page.background && <button type="button" className="slides-wide-button" onClick={props.backgroundEverywhere}>Aplicar em todos os slides</button>}
      {page.free && <label className="slides-check"><input type="checkbox" checked={settings.showGrid !== false} onChange={e => props.patchSettings({ showGrid: e.target.checked ? undefined : false })} />Mostrar pontos de grade</label>}
    </Section>
    <Section title="Anotações do apresentador">
      <textarea ref={notes} className="slides-field slides-notes" aria-label="Anotações do apresentador" placeholder="O que você quer falar neste slide. Só aparece para você." maxLength={20000} value={page.notes ?? ''} onChange={e => props.patchPage({ notes: e.target.value || undefined }, 'notes')} />
    </Section>
    {!page.free && <>
      <Section title="Tema da apresentação"><div className="slides-themes">{THEMES.map(theme => <button type="button" key={theme.id} aria-pressed={themeOf(settings.theme).id === theme.id} onClick={() => props.chooseTheme(theme.id)}>
        <span aria-hidden="true" style={{ background: theme.background, color: theme.title, fontFamily: FONTS[theme.titleFont].css }}>Aa<i style={{ background: theme.accent }} /></span>{theme.label}</button>)}</div></Section>
      <Section title="Ao apresentar">
        <label className="slides-line"><span>Transição</span><select aria-label="Transição entre slides" value={settings.transition ?? 'fade'} onChange={e => props.patchSettings({ transition: e.target.value as SlideTransition })}><option value="fade">Suave</option><option value="slide">Deslizar</option><option value="none">Nenhuma</option></select></label>
        <label className="slides-check"><input type="checkbox" checked={!!settings.showNumbers} onChange={e => props.patchSettings({ showNumbers: e.target.checked || undefined })} />Mostrar número do slide</label>
      </Section>
    </>}
  </aside>;

  const toggle = (key: 'bold' | 'italic' | 'underline') => patch({ [key]: !d[key] });
  return <aside className={`slides-inspector ${props.floating ? 'is-floating' : ''}`} aria-label="Propriedades">
    <header><strong>{many ? `${selected.length} elementos` : d.kind === 'shape' ? SHAPE_LABELS[d.shape ?? 'rect'] : KINDS[d.kind]}</strong><span>
      <IconButton label={locked ? 'Desbloquear' : 'Bloquear posição'} active={locked} onClick={() => patch({ locked: locked ? undefined : true })}>{locked ? <Lock /> : <LockOpen />}</IconButton>
      <IconButton label="Duplicar seleção" onClick={props.duplicate}><Copy /></IconButton>
      <IconButton label="Remover seleção" onClick={props.remove}><Trash2 /></IconButton>
    </span></header>
    {texts && <Section title="Formatação">
      <div className="slide-font-size" role="group" aria-label="Ajustar tamanho do texto">
        <IconButton label="Diminuir texto" disabled={d.fontSize <= 12} onClick={() => props.setTextSize(d.fontSize - 2)}><Minus /></IconButton>
        <input className="slide-font-range" aria-label="Tamanho do texto" type="range" min={12} max={160} step={1} value={d.fontSize} onPointerDown={() => checkpoint()} onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) checkpoint(); }} onChange={e => props.setTextSize(+e.target.value, false)} />
        <IconButton label="Aumentar texto" disabled={d.fontSize >= 160} onClick={() => props.setTextSize(d.fontSize + 2)}><Plus /></IconButton>
        <span className="slide-font-value" aria-label="Tamanho atual do texto">{d.fontSize} px</span>
      </div>
      <div className="slides-row"><select aria-label="Fonte" value={d.font ?? 'sans'} onChange={e => patch({ font: e.target.value as FontKey })}>{Object.entries(FONTS).map(([id, font]) => <option key={id} value={id}>{font.label}</option>)}</select>
        {!many && <IconButton label="Editar texto" disabled={d.locked} onClick={() => props.editText(node.id)}><Type /></IconButton>}</div>
      <div className="slides-segments"><span role="group" aria-label="Estilo">
        <IconButton label="Negrito" active={!!d.bold} onClick={() => toggle('bold')}><Bold /></IconButton><IconButton label="Itálico" active={!!d.italic} onClick={() => toggle('italic')}><Italic /></IconButton><IconButton label="Sublinhado" active={!!d.underline} onClick={() => toggle('underline')}><Underline /></IconButton></span>
        <span role="group" aria-label="Alinhamento do texto">
          <IconButton label="Texto à esquerda" active={!d.align || d.align === 'left'} onClick={() => patch({ align: 'left' })}><AlignLeft /></IconButton><IconButton label="Texto ao centro" active={d.align === 'center'} onClick={() => patch({ align: 'center' })}><AlignCenter /></IconButton><IconButton label="Texto à direita" active={d.align === 'right'} onClick={() => patch({ align: 'right' })}><AlignRight /></IconButton></span>
        <span role="group" aria-label="Lista"><IconButton label="Lista com marcadores" active={d.list === 'bullet'} onClick={() => patch({ list: d.list === 'bullet' ? undefined : 'bullet' })}><List /></IconButton><IconButton label="Lista numerada" active={d.list === 'number'} onClick={() => patch({ list: d.list === 'number' ? undefined : 'number' })}><ListOrdered /></IconButton></span>
        <span role="group" aria-label="Posição do texto na caixa"><IconButton label="Texto no alto da caixa" active={!d.valign || d.valign === 'top'} onClick={() => patch({ valign: 'top' })}><AlignVerticalJustifyStart /></IconButton><IconButton label="Texto no meio da caixa" active={d.valign === 'middle'} onClick={() => patch({ valign: 'middle' })}><AlignVerticalJustifyCenter /></IconButton><IconButton label="Texto no pé da caixa" active={d.valign === 'bottom'} onClick={() => patch({ valign: 'bottom' })}><AlignVerticalJustifyEnd /></IconButton></span></div>
      <Range label="Espaço entre linhas" title="Entrelinha" min={.9} max={2.4} step={.05} value={d.lineHeight ?? 1.3} checkpoint={checkpoint} onChange={lineHeight => patch({ lineHeight }, 'drag')} />
    </Section>}
    {!many && d.kind === 'image' && <Section title="Imagem">
      <button type="button" className="slides-wide-button" onClick={() => props.chooseImage(node.id)}><ImagePlus />{d.placeholder ? 'Escolher imagem' : 'Trocar imagem'}</button>
      {!d.placeholder && <label className="slides-line"><span>Encaixe</span><select aria-label="Encaixe da imagem" value={d.fit ?? 'contain'} onChange={e => patch({ fit: e.target.value as SlideItem['fit'] })}><option value="contain">Mostrar inteira</option><option value="cover">Preencher a moldura</option></select></label>}
    </Section>}
    {!many && d.kind === 'shape' && <Section title="Forma"><label className="slides-line"><span>Tipo</span><select aria-label="Tipo de forma" value={d.shape ?? 'rect'} onChange={e => patch({ shape: e.target.value as ShapeKind })}>{Object.entries(SHAPE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></Section>}
    {!kinds.has('image') && !kinds.has('video') && <Section title="Cores"><div className="slides-row slides-colors">
      {d.kind === 'shape' && d.shape !== 'line' && d.shape !== 'arrow' && <Color label="Cor de preenchimento" title="Preenchimento" value={d.background} onChange={background => patch({ background, backgroundRole: undefined }, 'fill')} />}
      <Color label="Cor do conteúdo" title={d.kind === 'shape' && d.shape !== 'line' && d.shape !== 'arrow' ? 'Contorno' : 'Cor'} value={d.color} fallback="#f4f4f5" onChange={color => patch({ color, colorRole: undefined, ...(d.kind === 'shape' && !d.strokeWidth && { strokeWidth: 3 }) }, 'color')} />
      {texts && <><Color label="Cor de fundo do texto" title="Fundo" value={d.background} onChange={background => patch({ background, backgroundRole: undefined }, 'fill')} />{d.background !== 'transparent' && <button type="button" className="slides-text-button" onClick={() => patch({ background: 'transparent', backgroundRole: undefined })}>Sem fundo</button>}</>}
      </div>
      {(d.kind === 'shape' || d.kind === 'drawing') && <Range label="Espessura do contorno" title="Espessura" min={d.kind === 'drawing' || d.shape === 'line' || d.shape === 'arrow' ? 1 : 0} max={40} value={d.strokeWidth ?? 0} unit=" px" checkpoint={checkpoint} onChange={strokeWidth => patch({ strokeWidth }, 'drag')} />}
    </Section>}
    <Section title={many ? 'Alinhar entre si' : page.free ? 'Posição' : 'Posição no slide'}>
      {(many || !page.free) && <div className="slides-segments"><span role="group" aria-label="Alinhar">
        <IconButton label="Alinhar à esquerda" onClick={() => props.align('left')}><AlignStartVertical /></IconButton><IconButton label="Centralizar na largura" onClick={() => props.align('center')}><AlignCenterVertical /></IconButton><IconButton label="Alinhar à direita" onClick={() => props.align('right')}><AlignEndVertical /></IconButton></span>
        <span role="group" aria-label="Alinhar na altura"><IconButton label="Alinhar em cima" onClick={() => props.align('top')}><AlignStartHorizontal /></IconButton><IconButton label="Centralizar na altura" onClick={() => props.align('middle')}><AlignCenterHorizontal /></IconButton><IconButton label="Alinhar embaixo" onClick={() => props.align('bottom')}><AlignEndHorizontal /></IconButton></span>
        {selected.length > 2 && <span role="group" aria-label="Distribuir"><IconButton label="Distribuir na largura" onClick={() => props.distribute('x')}><AlignHorizontalSpaceAround /></IconButton><IconButton label="Distribuir na altura" onClick={() => props.distribute('y')}><AlignVerticalSpaceAround /></IconButton></span>}</div>}
      {!many && <div className="slides-numbers"><NumberField label="Posição horizontal" title="X" value={node.position.x} onCommit={x => props.move({ x })} /><NumberField label="Posição vertical" title="Y" value={node.position.y} onCommit={y => props.move({ y })} /><NumberField label="Largura" title="L" min={4} value={box!.width} onCommit={width => props.move({ width })} /><NumberField label="Altura" title="A" min={4} value={box!.height} onCommit={height => props.move({ height })} /></div>}
      <div className="slides-segments"><span role="group" aria-label="Camadas"><IconButton label="Trazer para frente" onClick={() => props.layer('front')}><Layers /></IconButton><IconButton label="Enviar para trás" onClick={() => props.layer('back')}><ArrowDownToLine /></IconButton></span>{!many && <span><IconButton label="Aproximar conteúdo" onClick={() => props.focus(node)}><Scan /></IconButton></span>}</div>
    </Section>
    <Section title="Aparência">
      <Range label="Opacidade" title="Opacidade" min={5} max={100} value={(d.opacity ?? 1) * 100} unit="%" checkpoint={checkpoint} onChange={value => patch({ opacity: value >= 100 ? undefined : value / 100 }, 'drag')} />
      <Range label="Rotação" title="Rotação" min={-180} max={180} value={d.rotation ?? 0} unit="°" checkpoint={checkpoint} onChange={value => patch({ rotation: Math.abs(value) < 3 ? undefined : value }, 'drag')} />
      {(d.kind === 'text' || d.kind === 'image' || (d.kind === 'shape' && (d.shape ?? 'rect') === 'rect')) && <Range label="Cantos arredondados" title="Cantos" min={0} max={120} value={d.radius ?? 0} unit=" px" checkpoint={checkpoint} onChange={radius => patch({ radius }, 'drag')} />}
    </Section>
    {!many && d.kind !== 'video' && <Section title="Link ao clicar"><LinkField key={node.id} value={d.href} onCommit={href => patch({ href })} /></Section>}
  </aside>;
}
