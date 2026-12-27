import { buildDeck, type LayoutContent, type LayoutId } from './layouts';
import type { SlideData } from './types';

type Draft = { heading: string; level: number; bullets: string[]; numbered: boolean; paragraphs: string[]; quote: string[]; image?: string; notes: string[] };
const plain = (text: string) => text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`)(.+?)\1/g, '$2').replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|$|[.,;:!?])/g, '$1$2').trim();

/** Read Markdown (what ChatGPT writes by default) as one draft per slide. */
export function readOutline(text: string): Draft[] {
  const drafts: Draft[] = [];
  let current: Draft | null = null;
  let inNotes = false;
  const start = (heading = '', level = 2) => { current = { heading, level, bullets: [], numbered: false, paragraphs: [], quote: [], notes: [] }; drafts.push(current); inNotes = false; };
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (/^```/.test(line)) continue;
    if (!line) { inNotes = false; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { current = null; continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    // "### Subtítulo" inside a slide is one more line of it, not another slide.
    if (heading && heading[1].length <= 2) { start(plain(heading[2]).replace(/^slide\s*\d+\s*[:.–—-]\s*/i, ''), heading[1].length); continue; }
    if (!current) start();
    const notes = /^(?:\*\*|__)?(?:notas?(?: do (?:orador|apresentador))?|notes?)(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(.*)$/i.exec(line);
    if (notes) { inNotes = true; if (notes[1]) current!.notes.push(plain(notes[1])); continue; }
    if (inNotes) { current!.notes.push(plain(line)); continue; }
    const image = /^!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)$/.exec(line);
    if (image) { current!.image = image[1]; continue; }
    if (line.startsWith('>')) { current!.quote.push(plain(line.replace(/^>\s*/, ''))); continue; }
    const bullet = /^(?:[-*•+]|(\d+)[.)])\s+(.+)$/.exec(line);
    if (bullet) { if (bullet[1] && !current!.bullets.length) current!.numbered = true; current!.bullets.push(plain(bullet[2])); continue; }
    current!.paragraphs.push(plain(heading ? heading[2] : line));
  }
  return drafts.filter(d => d.heading || d.bullets.length || d.paragraphs.length || d.quote.length || d.image);
}

export function parseOutline(text: string, size = { width: 1280, height: 720 }, themeId?: string): { title: string; data: SlideData } {
  const drafts = readOutline(text);
  if (!drafts.length) throw new Error('Escreva pelo menos um título começando com # para criar os slides.');
  if (drafts.length > 100) throw new Error('O texto gera mais de 100 slides. Divida em partes menores.');
  const slides = drafts.flatMap((draft, index): { layout: LayoutId; content: LayoutContent }[] => {
    const notes = draft.notes.join('\n') || undefined;
    if (draft.quote.length && !draft.bullets.length) {
      const [author] = draft.quote.slice(-1).filter(line => draft.quote.length > 1 && /^[—–-]/.test(line));
      return [{ layout: 'quote', content: { title: (author ? draft.quote.slice(0, -1) : draft.quote).join(' '), subtitle: author?.replace(/^[—–-]\s*/, '') ?? draft.heading, notes } }];
    }
    const items = [...draft.paragraphs, ...draft.bullets];
    if (index === 0 && !draft.image && items.length <= 2 && draft.heading) return [{ layout: 'cover', content: { title: draft.heading, subtitle: items.join('\n'), notes } }];
    if (draft.image) return [{ layout: 'image', content: { title: draft.heading, items, image: draft.image, list: draft.bullets.length && !draft.paragraphs.length ? 'bullet' : undefined, notes } }];
    if (!items.length) return [{ layout: 'section', content: { title: draft.heading, subtitle: '', notes } }];
    // Long lists continue on the next slide instead of shrinking until nobody can read.
    const chunks: string[][] = [];
    for (let i = 0; i < items.length; i += 7) chunks.push(items.slice(i, i + 7));
    return chunks.map((chunk, i) => ({ layout: 'content', content: { title: i ? `${draft.heading} (continuação)` : draft.heading, items: chunk, list: draft.numbered && chunks.length === 1 ? 'number' : 'bullet', notes: i ? undefined : notes } }));
  });
  const data = buildDeck(slides, size, themeId);
  return { title: (drafts[0].heading || 'Apresentação').slice(0, 140), data: { ...data, nodes: data.nodes.filter(n => n.data.kind !== 'text' || n.data.text?.trim()) } };
}

export const OUTLINE_EXAMPLE = `# Título da apresentação
Uma frase de apoio

## Primeiro assunto
- Ponto principal
- Um exemplo
Notas: o que falar neste slide

## Uma frase marcante
> A frase que resume a ideia
> — Quem disse`;
export const AI_PROMPT = `Crie o conteúdo de uma apresentação de slides sobre: [ESCREVA O TEMA AQUI]

Responda somente com o texto em Markdown, neste formato:

${OUTLINE_EXAMPLE}

Regras:
- "# " só no título da capa. "## " começa cada novo slide.
- No máximo 5 tópicos por slide, com até 12 palavras cada.
- Em cada slide, uma linha "Notas:" com o que a pessoa deve falar.
- Entre 8 e 12 slides, terminando com uma chamada para ação.`;
