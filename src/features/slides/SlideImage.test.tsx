import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlideImage } from './SlideImage';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const answer = (status: number) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ type: 'cors', ok: false, status }));

describe('images of a presentation', () => {
  it('appears only when it is whole, and then tells its size', async () => {
    const onSize = vi.fn();
    render(<SlideImage src="https://example.com/a.jpg" alt="Retrato" onSize={onSize} />);
    const image = screen.getByAltText('Retrato');
    expect(image).not.toHaveAttribute('src'); expect(image).not.toBeVisible();
    await pass(30);
    expect(image).toHaveAttribute('src', 'https://example.com/a.jpg'); expect(image).not.toBeVisible();
    Object.defineProperty(image, 'naturalWidth', { value: 1080 }); Object.defineProperty(image, 'naturalHeight', { value: 1920 });
    fireEvent.load(image);
    expect(image).toBeVisible(); expect(onSize).toHaveBeenCalledWith(1080, 1920);
    expect(screen.queryByText('Carregando imagem…')).toBeNull();
  });
  it('asks again by itself, without ever showing a broken image', async () => {
    answer(503);
    render(<SlideImage src="https://example.com/a.jpg" alt="Retrato" />);
    const image = screen.getByAltText('Retrato');
    await pass(30); fireEvent.error(image);
    expect(image).not.toHaveAttribute('src'); expect(image).not.toBeVisible();
    expect(screen.getByText('Carregando imagem…')).toBeInTheDocument();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ type: 'opaqueredirect', ok: false, status: 0 }));
    await pass(1000);
    expect(image).toHaveAttribute('src'); fireEvent.load(image); expect(image).toBeVisible();
  });
  it('says while editing that the file no longer exists, and nothing on the slide', async () => {
    answer(404);
    const { rerender } = render(<SlideImage src="https://example.com/a.jpg" alt="Retrato" />);
    await pass(30); fireEvent.error(screen.getByAltText('Retrato')); await pass(1000);
    expect(screen.getByRole('status')).toHaveTextContent('não existe mais');
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toHaveClass('nodrag');
    rerender(<SlideImage quiet src="https://example.com/a.jpg" alt="Retrato" />);
    expect(screen.queryByRole('status')).toBeNull(); expect(document.body).toHaveTextContent(/^$/);
    rerender(<SlideImage src="https://example.com/a.jpg" alt="Retrato" />);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' })); await pass(30);
    expect(screen.getByAltText('Retrato')).toHaveAttribute('src');
  });
  it('comes back when the connection does', async () => {
    answer(503);
    render(<SlideImage src="https://example.com/a.jpg" alt="Retrato" />);
    await pass(30); fireEvent.error(screen.getByAltText('Retrato')); await pass(120000);
    expect(screen.getByRole('status')).toHaveTextContent('Confira sua conexão');
    fireEvent(window, new Event('online')); await pass(30);
    expect(screen.getByAltText('Retrato')).toHaveAttribute('src');
  });
  it('waits to be asked for until it is about to be seen, in the list of presentations', async () => {
    let see = (_entries: { isIntersecting: boolean }[]) => {};
    vi.stubGlobal('IntersectionObserver', class { constructor(callback: typeof see) { see = callback; } observe() {} disconnect() {} });
    render(<SlideImage quiet lazy src="https://example.com/a.jpg" alt="Capa" />);
    await pass(5000); act(() => see([{ isIntersecting: false }])); await pass(30);
    expect(screen.getByAltText('Capa')).not.toHaveAttribute('src');
    act(() => see([{ isIntersecting: true }])); await pass(30);
    expect(screen.getByAltText('Capa')).toHaveAttribute('src');
  });
});
