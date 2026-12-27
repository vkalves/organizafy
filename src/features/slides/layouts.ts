import { fill, paint, themeOf, type SlideTheme } from './theme';
import { emptySlides, type SlideData, type SlideItem, type SlideNode, type SlidePage } from './types';

export type FormatId = '16:9' | '4:3' | '1:1' | '4:5' | '9:16';
export const FORMATS: { id: FormatId; label: string; hint: string; width: number; height: number }[] = [
  { id: '16:9', label: 'Tela', hint: 'Reuniões e aulas', width: 1280, height: 720 },
  { id: '4:3', label: 'Clássico', hint: 'Projetores antigos', width: 960, height: 720 },
  { id: '1:1', label: 'Quadrado', hint: 'Post de carrossel', width: 1080, height: 1080 },
  { id: '4:5', label: 'Retrato', hint: 'Feed do Instagram', width: 1080, height: 1350 },
  { id: '9:16', label: 'Vertical', hint: 'Stories e Reels', width: 1080, height: 1920 },
];

export type LayoutId = 'cover' | 'content' | 'two' | 'image' | 'numbers' | 'quote' | 'section' | 'blank';
export const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: 'cover', label: 'Capa' },
  { id: 'content', label: 'Título e tópicos' },
  { id: 'two', label: 'Duas colunas' },
  { id: 'image', label: 'Texto e imagem' },
  { id: 'numbers', label: 'Números' },
  { id: 'quote', label: 'Citação' },
  { id: 'section', label: 'Divisão de assunto' },
  { id: 'blank', label: 'Em branco' },
];
export type LayoutContent = { title?: string; subtitle?: string; items?: string[]; columns?: string[][]; stats?: { value: string; label: string }[]; list?: 'bullet' | 'number'; image?: string; notes?: string };

/** Largest size whose estimated lines fit in the box, so long text is not cut. */
export function fitFont(text: string, width: number, height: number, max: number, lineHeight = 1.3) {
  const longest = Math.max(1, ...text.split(/\s+/).map(word => word.length));
  for (let size = Math.round(max); size > 14; size -= 1) {
    const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length * size * .56 / width)), 0);
    if (lines * size * lineHeight <= height && longest * size * .6 <= width) return size;
  }
  return 14;
}

export function buildLayout(id: LayoutId, page: Pick<SlidePage, 'id' | 'width' | 'height'>, theme: SlideTheme, content: LayoutContent = {}): SlideNode[] {
  const { width: w, height: h } = page;
  const s = Math.min(w, h) / 720;
  const tall = h >= w;
  const m = Math.round(72 * s);
  const inner = w - m * 2;
  const nodes: SlideNode[] = [];
  const add = (x: number, y: number, width: number, height: number, data: Partial<SlideItem> & Pick<SlideItem, 'kind'>) => {
    const box = { width: Math.round(width), height: Math.round(height) };
    nodes.push({ id: crypto.randomUUID(), type: 'slide', position: { x: Math.round(x), y: Math.round(y) }, style: box, ...box, zIndex: nodes.length + 1, data: { page: page.id, color: theme.text, background: 'transparent', fontSize: 24, ...data } });
  };
  const text = (value: string, x: number, y: number, width: number, height: number, max: number, data: Partial<SlideItem> = {}) => {
    const padding = data.padding ?? 0;
    const lineHeight = data.lineHeight ?? 1.3;
    const indent = data.list ? max * 1.2 : 0;
    add(x, y, width, height, { kind: 'text', text: value, padding, lineHeight, ...paint(theme, 'text'), ...data, fontSize: fitFont(value, width - padding * 2 - indent, height - padding * 2, max, lineHeight) });
  };
  const title = (value: string, x: number, y: number, width: number, height: number, max: number, data: Partial<SlideItem> = {}) =>
    text(value, x, y, width, height, max, { ...paint(theme, 'title'), font: theme.titleFont, bold: true, lineHeight: 1.12, ...data });
  const bar = (x: number, y: number, width: number, height: number) => add(x, y, width, height, { kind: 'shape', shape: 'rect', strokeWidth: 0, ...fill(theme, 'accent') });
  const heading = content.title ?? 'Título do slide';
  const top = tall ? h * .1 : 56 * s;
  const bodyTop = top + 124 * s;
  const bodyHeight = h - bodyTop - (tall ? h * .1 : 56 * s);

  if (id === 'cover') {
    const middle = h * (tall ? .46 : .5);
    title(content.title ?? 'Título da apresentação', m, middle - 190 * s, inner, 220 * s, 80 * s, { valign: 'bottom', lineHeight: 1.08 });
    text(content.subtitle ?? 'Subtítulo ou nome de quem apresenta', m, middle + 54 * s, inner * (tall ? 1 : .75), 90 * s, 30 * s, paint(theme, 'muted'));
    bar(m, h - m - 8 * s, 72 * s, 8 * s);
  }
  if (id === 'section') {
    bar(0, 0, 20 * s, h);
    title(content.title ?? 'Novo assunto', m, h / 2 - 110 * s, inner, 150 * s, 68 * s, { valign: 'bottom' });
    text(content.subtitle ?? 'Uma frase para situar quem está assistindo', m, h / 2 + 60 * s, inner * (tall ? 1 : .7), 80 * s, 26 * s, paint(theme, 'muted'));
  }
  if (id === 'content') {
    title(heading, m, top, inner, 96 * s, 46 * s, { valign: 'middle' });
    text((content.items ?? ['Primeiro ponto importante', 'Segundo ponto, com um exemplo', 'Terceiro ponto para fechar']).join('\n'), m, bodyTop, inner, bodyHeight, 32 * s, { list: content.list ?? 'bullet', lineHeight: 1.5 });
  }
  if (id === 'two') {
    title(heading, m, top, inner, 96 * s, 46 * s, { valign: 'middle' });
    const columns = content.columns ?? [['Antes', 'Como era feito', 'O que atrapalhava'], ['Depois', 'Como fica agora', 'O que melhora']];
    const gap = 28 * s;
    const width = tall ? inner : (inner - gap) / 2;
    const height = tall ? (bodyHeight - gap) / 2 : bodyHeight;
    columns.slice(0, 2).forEach((lines, i) => {
      const x = m + (tall ? 0 : i * (width + gap)), y = bodyTop + (tall ? i * (height + gap) : 0);
      add(x, y, width, height, { kind: 'shape', shape: 'rect', radius: Math.round(18 * s), strokeWidth: 0, ...fill(theme, 'surface') });
      title(lines[0] ?? '', x + 32 * s, y + 28 * s, width - 64 * s, 48 * s, 28 * s, { valign: 'middle' });
      text(lines.slice(1).join('\n'), x + 32 * s, y + 92 * s, width - 64 * s, height - 120 * s, 26 * s, { list: 'bullet', lineHeight: 1.5 });
    });
  }
  if (id === 'image') {
    const picture: Partial<SlideItem> = { fit: 'cover', name: 'Imagem', ...(content.image ? { src: content.image } : { placeholder: true }), ...paint(theme, 'muted'), ...fill(theme, 'surface') };
    const items = (content.items ?? ['Explique a imagem em poucas palavras', 'Um detalhe que merece atenção']).join('\n');
    if (tall) {
      add(0, 0, w, h * .46, { kind: 'image', ...picture });
      title(heading, m, h * .46 + 48 * s, inner, 110 * s, 46 * s, { valign: 'middle' });
      text(items, m, h * .46 + 180 * s, inner, h * .54 - 240 * s, 30 * s, { list: content.list, lineHeight: 1.5 });
    } else {
      const split = w * .54;
      title(heading, m, 96 * s, split - m - 48 * s, 170 * s, 46 * s, { valign: 'bottom' });
      text(items, m, 296 * s, split - m - 48 * s, h - 360 * s, 28 * s, { list: content.list, lineHeight: 1.5 });
      add(split, 0, w - split, h, { kind: 'image', ...picture });
    }
  }
  if (id === 'numbers') {
    title(heading, m, top, inner, 96 * s, 46 * s, { valign: 'middle' });
    const stats = (content.stats ?? [{ value: '87%', label: 'dos clientes voltam' }, { value: '3x', label: 'mais rápido que antes' }, { value: '12 mil', label: 'pessoas atendidas' }]).slice(0, 4);
    const gap = 24 * s;
    const width = tall ? inner : (inner - gap * (stats.length - 1)) / stats.length;
    const height = tall ? (bodyHeight - gap * (stats.length - 1)) / stats.length : Math.min(bodyHeight, 340 * s);
    const start = bodyTop + (tall ? 0 : (bodyHeight - height) / 2);
    stats.forEach((stat, i) => {
      const x = m + (tall ? 0 : i * (width + gap)), y = start + (tall ? i * (height + gap) : 0);
      add(x, y, width, height, { kind: 'shape', shape: 'rect', radius: Math.round(18 * s), strokeWidth: 0, ...fill(theme, 'surface') });
      title(stat.value, x + 28 * s, y + height * .18, width - 56 * s, height * .36, 76 * s, { ...paint(theme, 'accent'), valign: 'bottom', font: theme.titleFont });
      text(stat.label, x + 28 * s, y + height * .6, width - 56 * s, height * .28, 24 * s, paint(theme, 'muted'));
    });
  }
  if (id === 'quote') {
    const middle = h / 2;
    title('“', m, middle - 230 * s, 160 * s, 130 * s, 160 * s, { ...paint(theme, 'accent'), font: 'serif', lineHeight: 1 });
    title(content.title ?? 'Uma frase curta que resume a ideia que você quer deixar.', m, middle - 110 * s, inner, 210 * s, 46 * s, { bold: false, valign: 'middle', lineHeight: 1.25 });
    text(content.subtitle ?? 'Nome de quem disse', m, middle + 124 * s, inner, 44 * s, 24 * s, paint(theme, 'muted'));
  }
  return nodes;
}

export const newPage = (size: { width: number; height: number }, name?: string): SlidePage => ({ id: crypto.randomUUID(), width: size.width, height: size.height, ...(name && { name }) });

type Outline = { layout: LayoutId; content?: LayoutContent }[];
export function buildDeck(slides: Outline, size: { width: number; height: number }, themeId?: string): SlideData {
  const theme = themeOf(themeId);
  const pages: SlidePage[] = [];
  const nodes: SlideNode[] = [];
  for (const { layout, content } of slides) {
    const page: SlidePage = { ...newPage(size), ...(content?.notes && { notes: content.notes }) };
    pages.push(page);
    nodes.push(...buildLayout(layout, page, theme, content));
  }
  return { ...emptySlides(), theme: theme.id, transition: 'fade', pages, nodes };
}

export type TemplateId = 'blank' | 'pitch' | 'lesson' | 'report' | 'carousel' | 'board';
export const TEMPLATES: { id: TemplateId; label: string; description: string; format?: FormatId; slides: Outline }[] = [
  { id: 'blank', label: 'Do zero', description: 'Uma capa e um slide de tópicos.', slides: [{ layout: 'cover' }, { layout: 'content' }] },
  { id: 'pitch', label: 'Vender uma ideia', description: 'Problema, solução, números e pedido.', slides: [
    { layout: 'cover', content: { title: 'Nome do projeto', subtitle: 'O que ele faz, em uma frase' } },
    { layout: 'content', content: { title: 'O problema', items: ['Quem sente essa dor', 'Quanto isso custa hoje', 'Por que ainda não foi resolvido'] } },
    { layout: 'image', content: { title: 'A solução', items: ['O que você oferece', 'O que muda para o cliente'] } },
    { layout: 'numbers', content: { title: 'Resultados até aqui' } },
    { layout: 'two', content: { title: 'Por que nós', columns: [['Outras opções', 'Mais caras', 'Mais lentas'], ['Nossa proposta', 'Preço claro', 'Pronta em dias']] } },
    { layout: 'cover', content: { title: 'Vamos conversar?', subtitle: 'Seu contato aqui' } },
  ] },
  { id: 'lesson', label: 'Aula ou treinamento', description: 'Objetivo, conteúdo, exercício e resumo.', slides: [
    { layout: 'cover', content: { title: 'Tema da aula', subtitle: 'Seu nome e a data' } },
    { layout: 'content', content: { title: 'O que você vai aprender', items: ['Primeiro objetivo', 'Segundo objetivo', 'Terceiro objetivo'], list: 'number' } },
    { layout: 'section', content: { title: 'Parte 1', subtitle: 'O conceito principal' } },
    { layout: 'image', content: { title: 'Na prática' } },
    { layout: 'content', content: { title: 'Exercício', items: ['O que fazer', 'Quanto tempo leva', 'Como conferir a resposta'], list: 'number' } },
    { layout: 'quote', content: { title: 'A frase que resume a aula.', subtitle: 'Para lembrar depois' } },
  ] },
  { id: 'report', label: 'Relatório de resultados', description: 'Resumo, números, análise e próximos passos.', slides: [
    { layout: 'cover', content: { title: 'Resultados do mês', subtitle: 'Equipe e período' } },
    { layout: 'numbers', content: { title: 'Resumo em números', stats: [{ value: '0%', label: 'crescimento' }, { value: 'R$ 0', label: 'receita' }, { value: '0', label: 'novos clientes' }] } },
    { layout: 'two', content: { title: 'O que aconteceu', columns: [['Deu certo', 'Primeira conquista', 'Segunda conquista'], ['Precisa melhorar', 'Primeiro desafio', 'Segundo desafio']] } },
    { layout: 'content', content: { title: 'Próximos passos', items: ['Ação, responsável e prazo', 'Ação, responsável e prazo', 'Ação, responsável e prazo'], list: 'number' } },
  ] },
  { id: 'carousel', label: 'Carrossel', description: 'Gancho, três pontos e chamada final.', format: '4:5', slides: [
    { layout: 'cover', content: { title: 'O gancho que faz parar o dedo', subtitle: 'Arraste para o lado' } },
    { layout: 'image', content: { title: '1. Primeiro ponto', items: ['Uma ideia por slide'] } },
    { layout: 'image', content: { title: '2. Segundo ponto', items: ['Texto curto e direto'] } },
    { layout: 'image', content: { title: '3. Terceiro ponto', items: ['Mostre um exemplo'] } },
    { layout: 'quote', content: { title: 'Salve para usar depois.', subtitle: '@seuperfil' } },
  ] },
  { id: 'board', label: 'Painel livre', description: 'Uma tela sem limites, para explorar ideias.', slides: [] },
];
export function createFromTemplate(id: TemplateId, format: FormatId, themeId: string): SlideData {
  if (id === 'board') return emptySlides();
  const size = FORMATS.find(f => f.id === format) ?? FORMATS[0];
  return buildDeck(TEMPLATES.find(t => t.id === id)!.slides, size, themeId);
}
