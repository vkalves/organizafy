import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFromTemplate } from './layouts';
import { SlidesEditor } from './SlidesEditor';
import { themeOf } from './theme';
import { emptySlides, nodesOn, type SlideData } from './types';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { callback: ResizeObserverCallback; constructor(callback: ResizeObserverCallback) { this.callback = callback; } observe(target: Element) { queueMicrotask(() => this.callback([{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry], this as unknown as ResizeObserver)); } unobserve() {} disconnect() {} });
  for (const [name, value] of [['offsetWidth', 1000], ['offsetHeight', 700], ['clientWidth', 1000], ['clientHeight', 700]] as const) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const setup = (data: SlideData, presentOnOpen = false) => {
  const onSave = vi.fn().mockResolvedValue(true);
  render(<SlidesEditor row={{ id: 'deck', title: 'Minha ideia', data, updated_at: '2026-10-01T00:00:00Z' }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} presentOnOpen={presentOnOpen} />);
  const saved = async (): Promise<SlideData> => { onSave.mockClear(); fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' })); await waitFor(() => expect(onSave).toHaveBeenCalled()); return onSave.mock.lastCall![1]; };
  return { onSave, saved };
};
const thumbs = () => document.querySelectorAll('.slides-thumb').length;
const menu = (name: string, item: string | RegExp) => { fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' }); fireEvent.click(screen.getByRole('menuitem', { name: item })); };

describe('editing a presentation with slides', () => {
  it('adds a slide after the current one, undoes, redoes and saves it', async () => {
    const data = createFromTemplate('blank', '16:9', 'prata'), count = data.pages!.length;
    const { saved } = setup(data);
    menu('Novo slide', 'Números');
    expect(thumbs()).toBe(count + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(thumbs()).toBe(count);
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    const result = await saved();
    expect(result.pages).toHaveLength(count + 1);
    expect(result.pages![0].id).toBe(data.pages![0].id);
    expect(nodesOn(result.nodes, result.pages![1].id).length).toBeGreaterThan(3);
  });
  it('saves speaker notes with the slide they belong to', async () => {
    const data = createFromTemplate('pitch', '16:9', 'prata');
    const { saved } = setup(data);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 2' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Anotações do apresentador' }), { target: { value: 'Contar o caso real' } });
    const result = await saved();
    expect(result.pages!.map(p => p.notes)).toEqual(data.pages!.map((p, i) => i === 1 ? 'Contar o caso real' : p.notes));
  });
  it('applies a theme to all slides with one undo', async () => {
    const data = createFromTemplate('pitch', '16:9', 'prata');
    const { saved } = setup(data);
    fireEvent.click(screen.getByRole('button', { name: 'Oceano' }));
    const result = await saved(), theme = themeOf(result.theme);
    expect(theme.label).toBe('Oceano');
    const titles = result.nodes.filter(n => n.data.colorRole === 'title');
    expect(new Set(titles.map(n => n.data.page)).size).toBeGreaterThan(1);
    expect(titles.every(n => n.data.color === theme.title)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect((await saved()).theme).toBe(data.theme);
  });
  it('does not rewrite a presentation from before slides existed', async () => {
    const data: SlideData = { ...emptySlides(), nodes: [{ id: 'old', type: 'slide', position: { x: 10, y: 20 }, style: { width: 300, height: 100 }, data: { kind: 'text', text: 'Antigo', color: '#ffffff', background: 'transparent', fontSize: 36 } }] };
    const { onSave, saved } = setup(data);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Outro nome' } });
    const result = await saved();
    expect(result).not.toHaveProperty('pages');
    expect(result.nodes[0].position).toEqual({ x: 10, y: 20 });
  });
});

describe('presenting', () => {
  const counter = () => document.querySelector('.slides-counter')?.textContent?.replace(/\s/g, '');
  it('moves with the keyboard, stops at the ends and leaves with Escape', async () => {
    const data = createFromTemplate('blank', '16:9', 'prata'), total = data.pages!.length;
    const { onSave } = setup(data, true);
    await waitFor(() => expect(counter()).toBe(`1/${total}`));
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(counter()).toBe(`1/${total}`);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(counter()).toBe(`2/${total}`);
    fireEvent.keyDown(document.body, { key: 'Home' });
    expect(counter()).toBe(`1/${total}`);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(counter()).toBeUndefined());
    expect(onSave).not.toHaveBeenCalled();
  });
});
