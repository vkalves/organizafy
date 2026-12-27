import { describe, expect, it } from 'vitest';
import { AI_PROMPT, OUTLINE_EXAMPLE, parseOutline } from './outline';
import { nodesOn, type SlideData } from './types';

const texts = (data: SlideData, index: number) => nodesOn(data.nodes, data.pages![index].id).flatMap(n => n.data.text ?? []).join('\n');

describe('text to slides', () => {
  it('turns the example shown to people into a cover, a list and a quote', () => {
    const { title, data } = parseOutline(OUTLINE_EXAMPLE);
    expect(title).toBe('Título da apresentação');
    expect(data.pages).toHaveLength(3);
    expect(texts(data, 0)).toContain('Uma frase de apoio');
    expect(texts(data, 1)).toContain('Ponto principal\nUm exemplo');
    expect(data.pages![1].notes).toBe('o que falar neste slide');
    expect(texts(data, 1)).not.toContain('o que falar');
    expect(texts(data, 2)).toContain('Quem disse');
    expect(AI_PROMPT).toContain(OUTLINE_EXAMPLE);
  });
  it('cleans formatting and "Slide 2:" prefixes that assistants usually add', () => {
    const { data } = parseOutline('# Capa\n\n---\n\n## Slide 2: **Por que agora**\n\n* **Rápido**: em `dois` dias\n* [Site](https://example.com)\n\n**Notas:** respirar');
    expect(data.pages).toHaveLength(2);
    expect(texts(data, 1)).toBe('Por que agora\nRápido: em dois dias\nSite');
    expect(data.pages![1].notes).toBe('respirar');
  });
  it('continues long lists on another slide without losing items', () => {
    const items = Array.from({ length: 10 }, (_, i) => `Item ${i + 1}`);
    const { data } = parseOutline(`# Capa\n## Lista\n${items.map(i => `- ${i}`).join('\n')}`);
    expect(data.pages).toHaveLength(3);
    expect(texts(data, 2)).toContain('Lista (continuação)');
    const all = `${texts(data, 1)}\n${texts(data, 2)}`.split('\n');
    expect(items.every(i => all.includes(i))).toBe(true);
  });
  it('keeps "###" inside the slide and numbered lists numbered', () => {
    const { data } = parseOutline('# Capa\n## Passos\n### Antes\n1. Um\n2. Dois');
    expect(data.pages).toHaveLength(2);
    expect(nodesOn(data.nodes, data.pages![1].id).some(n => n.data.list === 'number')).toBe(true);
  });
  it('explains what to do with empty or gigantic text', () => {
    expect(() => parseOutline('   \n')).toThrow('Escreva pelo menos um título');
    expect(() => parseOutline('## a\n'.repeat(101))).toThrow('mais de 100 slides');
  });
});
