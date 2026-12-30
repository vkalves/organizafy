import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { expect, vi } from 'vitest';
import { SlidesEditor } from './SlidesEditor';
import { emptySlides, type SlideData, type SlideNode, type SlideRow } from './types';

/** What the panel asks the browser, and jsdom does not know. */
export function fakeScreen() {
  vi.stubGlobal('ResizeObserver', class { callback: ResizeObserverCallback; constructor(callback: ResizeObserverCallback) { this.callback = callback; } observe(target: Element) { queueMicrotask(() => this.callback([{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry], this as unknown as ResizeObserver)); } unobserve() {} disconnect() {} });
  for (const side of ['offset', 'client']) {
    Object.defineProperty(HTMLElement.prototype, `${side}Width`, { configurable: true, get: () => 1000 });
    Object.defineProperty(HTMLElement.prototype, `${side}Height`, { configurable: true, get: () => 700 });
  }
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
}
export const row = (data: Partial<SlideData> = {}): SlideRow => ({ id: 'board-test', title: 'Apresentação', data: { ...emptySlides(), ...data }, updated_at: '2026-10-01T00:00:00Z' });
export function setup(onSave = vi.fn().mockResolvedValue(true), of = row(), userId = 'tester') {
  const onBack = vi.fn();
  const onUpload = vi.fn().mockResolvedValue({ src: 'https://example.com/a.mp4', storagePath: 'tester/slides/a.mp4' });
  const view = render(createElement(SlidesEditor, { row: of, userId, onSave, onBack, onUpload }));
  return { onSave, onBack, onUpload, ...view };
}
/** The panel itself, without the thumbnails of the scenes. */
export const panel = () => within(document.querySelector<HTMLElement>('.slides-stage')!);
/** What each scene is called, in order, with a mark on the one that is open. */
export const scenes = () => [...document.querySelectorAll('.scene-open')].map(b => b.getAttribute('aria-label')!.replace(/^Cena \d+: /, '') + (b.getAttribute('aria-current') ? '*' : ''));
export async function write(text: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
  const input = await screen.findByLabelText('Texto do slide');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
}
export async function savedNodes(onSave: ReturnType<typeof vi.fn>, count: number): Promise<(SlideNode & { width: number; height: number })[]> {
  await waitFor(() => { if (count > 1) expect(document.querySelectorAll('.react-flow__node')).toHaveLength(count); });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
  await waitFor(() => { expect(document.querySelector('.slides-save-status')).toHaveTextContent('Salvo'); expect(onSave.mock.lastCall?.[1].nodes).toHaveLength(count); });
  return onSave.mock.lastCall![1].nodes;
}
