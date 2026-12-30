import { useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpToLine, AlignCenter, AlignLeft, AlignRight, Bold, Captions, Columns3, Copy, GalleryHorizontal, LayoutGrid, Minus, Plus, Rows3, Trash2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BrandIcon, type MindIconName } from '../mindmap/BrandIcons';
import { EMOJIS, emojiUrl } from './emojis';
import { isPlainLogo, LOGOS, logoUrl } from './logos';
import type { Arrangement } from './layout';
import type { SlideItem, SlideNode } from './types';

export function IconButton({ label, children, onClick, active, disabled }: { label: string; children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return <button type="button" className="slides-tool" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}>{children}</button>;
}
const COLORS = [['#ffffff', 'Branco'], ['#ff3b30', 'Vermelho'], ['#5cff2e', 'Verde'], ['#ffd60a', 'Amarelo'], ['#3b9eff', 'Azul']] as const;
export const MAX_FONT = 400;

export function Colors({ value, onChange, label = 'Cor do conteúdo' }: { value: string; onChange: (color: string) => void; label?: string }) {
  return <div className="slides-colors" role="group" aria-label="Cores">
    {COLORS.map(([color, name]) => <button key={color} type="button" title={name} aria-label={name} aria-pressed={value.toLowerCase() === color} style={{ background: color }} onClick={() => onChange(color)} />)}
    <input type="color" title="Outra cor" aria-label={label} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={e => onChange(e.target.value)} />
  </div>;
}
export function Thickness({ value, onChange }: { value: number; onChange: (width: number) => void }) {
  return <div className="slides-thickness" role="group" aria-label="Espessura do traço">
    {([[8, 'Fino'], [16, 'Médio'], [28, 'Grosso']] as const).map(([width, name]) => <button key={width} type="button" title={name} aria-label={`Traço ${name.toLowerCase()}`} aria-pressed={value === width} onClick={() => onChange(width)}><i style={{ height: 2 + width / 4 }} /></button>)}
  </div>;
}

function Picker({ label, icon, search, children }: { label: string; icon: ReactNode; search: string; children: (query: string, close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState('');
  return <Popover open={open} onOpenChange={next => { setOpen(next); setQuery(''); }}>
    <PopoverTrigger asChild><button type="button">{icon}{label}</button></PopoverTrigger>
    <PopoverContent align="start" sideOffset={10} className="slides-picker z-[120]" onCloseAutoFocus={e => e.preventDefault()}>
      <input autoFocus aria-label={search} placeholder={`${search}…`} value={query} onChange={e => setQuery(e.target.value)} />
      {children(query.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, ''), () => setOpen(false))}
    </PopoverContent>
  </Popover>;
}
export function EmojiPicker({ icon, onPick }: { icon: ReactNode; onPick: (id: string) => void }) {
  return <Picker label="Emoji" icon={icon} search="Buscar emoji">{(query, close) => {
    const found = EMOJIS.filter(e => e.words.includes(query) || e.char === query);
    return found.length ? <div className="slides-emoji-grid">{found.map(e => <button key={e.id} type="button" title={e.words.split(' ')[0]} aria-label={e.words.split(' ')[0]} onClick={() => { close(); onPick(e.id); }}><img loading="lazy" src={emojiUrl(e.id)} alt={e.char} /></button>)}</div> : <p>Nenhum emoji encontrado.</p>;
  }}</Picker>;
}
export function LogoPicker({ icon, onPick }: { icon: ReactNode; onPick: (id: string, name: string) => void }) {
  return <Picker label="Logo" icon={icon} search="Buscar logos">{(query, close) => {
    const found = LOGOS.filter(i => `${i.label} ${i.words}`.toLowerCase().includes(query)), groups = [...new Set(found.map(i => i.group))];
    return found.length ? <div className="slides-logo-list">{groups.map(group => <section key={group} aria-label={group}><h3>{group}</h3><div className="slides-logo-grid">
      {found.filter(i => i.group === group).map(i => <button key={i.id} type="button" onClick={() => { close(); onPick(i.id, i.label); }}>{isPlainLogo(i.id) ? <BrandIcon name={i.id as MindIconName} /> : <img loading="lazy" src={logoUrl(i.id)} alt="" />}<span>{i.label}</span></button>)}
    </div></section>)}</div> : <p>Nenhum logo encontrado.</p>;
  }}</Picker>;
}

type Actions = {
  patch: (data: Partial<SlideItem>) => void; setTextSize: (value: number, record?: boolean) => void; checkpoint: () => void;
  caption: () => void; arrange: (mode: Arrangement | 'separate') => void; layer: (to: 'front' | 'back') => void; duplicate: () => void; remove: () => void;
};
/** Only what makes sense for the current selection. */
export function SelectionBar({ selection, patch, setTextSize, checkpoint, caption, arrange, layer, duplicate, remove }: { selection: SlideNode[] } & Actions) {
  const [{ data }] = selection;
  const all = (...kinds: SlideItem['kind'][]) => selection.every(n => kinds.includes(n.data.kind));
  const text = all('text');
  return <div className="slides-selection" role="toolbar" aria-label="Opções do elemento">
    {text && <>
      <div className="slide-font-size" role="group" aria-label="Ajustar tamanho do texto">
        <IconButton label="Diminuir texto" disabled={data.fontSize <= 12} onClick={() => setTextSize(data.fontSize - 4)}><Minus /></IconButton>
        <input className="slide-font-range" aria-label="Tamanho do texto" type="range" min={12} max={MAX_FONT} step={1} value={data.fontSize} onPointerDown={checkpoint} onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) checkpoint(); }} onChange={e => setTextSize(+e.target.value, false)} />
        <IconButton label="Aumentar texto" disabled={data.fontSize >= MAX_FONT} onClick={() => setTextSize(data.fontSize + 4)}><Plus /></IconButton>
        <span className="slide-font-value" aria-label="Tamanho atual do texto">{Math.round(data.fontSize)}</span>
      </div>
      {/* With many texts, how each one is written makes less sense, and leaves room for how to arrange them. */}
      {selection.length === 1 && <IconButton label="Negrito" active={!!data.bold} onClick={() => patch({ bold: !data.bold })}><Bold /></IconButton>}
      {selection.length === 1 && (['left', 'center', 'right'] as const).map((align, i) => <IconButton key={align} label={['Alinhar à esquerda', 'Centralizar texto', 'Alinhar à direita'][i]} active={(data.align || 'left') === align} onClick={() => patch({ align })}>{[<AlignLeft key="l" />, <AlignCenter key="c" />, <AlignRight key="r" />][i]}</IconButton>)}
    </>}
    {selection.every(n => ['text', 'drawing'].includes(n.data.kind) || (n.data.kind === 'logo' && isPlainLogo(n.data.icon))) && <Colors value={data.color} onChange={color => patch({ color })} />}
    {text && !data.tight && <button type="button" className="slides-textbutton" onClick={() => patch({ background: data.background === 'transparent' ? '#18181b' : 'transparent' })}>{data.background === 'transparent' ? 'Com fundo' : 'Sem fundo'}</button>}
    {all('drawing') && <Thickness value={data.strokeWidth ?? 16} onChange={strokeWidth => patch({ strokeWidth })} />}
    {selection.length === 1 && all('image', 'video', 'emoji', 'logo') && <button type="button" className="slides-textbutton" onClick={caption}><Captions />Título em cima</button>}
    {selection.length > 1 && <>
      <IconButton label="Colocar lado a lado" onClick={() => arrange('row')}><Columns3 /></IconButton>
      <IconButton label="Colocar um embaixo do outro" onClick={() => arrange('column')}><Rows3 /></IconButton>
      <IconButton label="Colocar em grade" onClick={() => arrange('grid')}><LayoutGrid /></IconButton>
      <button type="button" className="slides-textbutton" onClick={() => arrange('separate')}><GalleryHorizontal />Uma cena para cada</button>
    </>}
    <span className="slides-toolbar-divider" aria-hidden="true" />
    <IconButton label="Trazer para frente" onClick={() => layer('front')}><ArrowUpToLine /></IconButton>
    <IconButton label="Enviar para trás" onClick={() => layer('back')}><ArrowDownToLine /></IconButton>
    <IconButton label="Duplicar seleção" onClick={duplicate}><Copy /></IconButton>
    <IconButton label="Remover seleção" onClick={remove}><Trash2 /></IconButton>
  </div>;
}
