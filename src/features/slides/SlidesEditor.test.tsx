import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlidesEditor } from './SlidesEditor';
import { emptySlides, type SlideNode } from './types';
import { prepare } from './incoming';

vi.mock('./incoming', async original => { const real = await original<typeof import('./incoming')>(); return { ...real, prepare: vi.fn(real.prepare) }; });

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { callback: ResizeObserverCallback; constructor(callback: ResizeObserverCallback) { this.callback = callback; } observe(target: Element) { queueMicrotask(() => this.callback([{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry], this as unknown as ResizeObserver)); } unobserve() {} disconnect() {} });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 700 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 700 });
  vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
});
beforeEach(() => localStorage.clear());
afterEach(() => cleanup());
const row = () => ({ id: 'board-test', title: 'Apresentação', data: emptySlides(), updated_at: '2026-10-01T00:00:00Z' });
const text = (id: string, x: number, y = 0): SlideNode => ({ id, type: 'slide', position: { x, y }, width: 400, height: 200, style: { width: 400, height: 200 }, data: { kind: 'text', text: id, color: '#ffffff', background: 'transparent', fontSize: 88, tight: true } });
function setup(onSave = vi.fn().mockResolvedValue(true), nodes: SlideNode[] = []) {
  const onBack = vi.fn();
  const onUpload = vi.fn().mockResolvedValue({ src: 'https://example.com/a.mp4', storagePath: 'tester/slides/a.mp4' });
  const view = render(<SlidesEditor row={{ ...row(), data: { ...emptySlides(), nodes } }} userId="tester" onSave={onSave} onBack={onBack} onUpload={onUpload} />);
  return { onSave, onBack, onUpload, ...view };
}

async function write(text: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
  const input = await screen.findByLabelText('Texto do slide');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
}
async function savedNodes(onSave: ReturnType<typeof vi.fn>, count: number) {
  await waitFor(() => { if (count > 1) expect(document.querySelectorAll('.react-flow__node')).toHaveLength(count); });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
  await waitFor(() => { expect(screen.getByRole('status')).toHaveTextContent('Salvo'); expect(onSave.mock.lastCall?.[1].nodes).toHaveLength(count); });
  return onSave.mock.lastCall![1].nodes;
}
describe('SlidesEditor interaction and persistence', () => {
  it('preserves imported background and grid preferences after editing and saving', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<SlidesEditor row={{ ...row(), data: { ...emptySlides(), background: '#000000', showGrid: false } }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} />);
    expect(document.querySelector('.react-flow__background')).toBeNull();
    expect(screen.getByLabelText('Painel livre de slides')).toHaveStyle({ backgroundColor: '#000000' });
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Título editado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.lastCall[1]).toMatchObject({ background: '#000000', showGrid: false });
  });

  it('adds a searchable logo in fullscreen, saves it and restores its identity after reopening', async () => {
    const { onSave, unmount } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    fireEvent.click(screen.getByRole('button', { name: 'Logo' }));
    fireEvent.change(screen.getByLabelText('Buscar logos'), { target: { value: 'telegram' } });
    expect(screen.queryByRole('button', { name: 'Instagram' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Telegram' }));
    expect(await screen.findByRole('img', { name: 'Telegram' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Telegram' })).toHaveAttribute('src', '/logos/telegram.svg');
    expect(screen.queryByLabelText('Cor do conteúdo')).toBeNull();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const data = onSave.mock.lastCall[1];
    expect(data.nodes[0].data).toMatchObject({ kind: 'logo', icon: 'telegram', background: 'transparent' });
    unmount();
    render(<SlidesEditor row={{ ...row(), data }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} />);
    expect(await screen.findByRole('img', { name: 'Telegram' })).toBeVisible();
  });

  it('adjusts text with plus, minus and a slider, with one undo for an entire drag', async () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.blur(await screen.findByLabelText('Texto do slide'));
    const slider = screen.getByRole('slider', { name: 'Tamanho do texto' });
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar texto' }));
    expect(slider).toHaveValue('92');
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir texto' }));
    expect(slider).toHaveValue('88');
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '100' } });
    fireEvent.change(slider, { target: { value: '140' } });
    fireEvent.pointerUp(slider);
    expect(screen.getByLabelText('Tamanho atual do texto')).toHaveTextContent('140');
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    // Undo restores nodes without the transient selection flag.
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes[0].data.fontSize).toBe(140));
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes[0].data.fontSize).toBe(88));
  });

  it('disables size buttons at the limits and supports keyboard adjustment', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.blur(await screen.findByLabelText('Texto do slide'));
    const slider = screen.getByRole('slider', { name: 'Tamanho do texto' });
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.change(slider, { target: { value: '400' } });
    expect(screen.getByRole('button', { name: 'Aumentar texto' })).toBeDisabled();
    fireEvent.keyDown(slider, { key: 'Home' });
    fireEvent.change(slider, { target: { value: '12' } });
    expect(screen.getByRole('button', { name: 'Diminuir texto' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aumentar texto' })).toBeEnabled();
  });

  it('adds editable text, saves its content, and restores after reopening', async () => {
    const { onSave, unmount } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    const text = await screen.findByRole('textbox', { name: 'Texto do slide' });
    fireEvent.change(text, { target: { value: 'Minha ideia' } });
    fireEvent.blur(text);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Salvo'));
    expect(onSave.mock.lastCall[1].nodes[0].data.text).toBe('Minha ideia');
    const data = onSave.mock.lastCall[1];
    unmount();
    render(<SlidesEditor row={{ ...row(), data }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} />);
    expect(await screen.findByText('Minha ideia')).toBeVisible();
  });
  it('serializes concurrent saves so the latest edit wins', async () => {
    let release: (value: boolean) => void;
    const onSave = vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { release = resolve; })).mockResolvedValue(true);
    setup(onSave);
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Primeiro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Segundo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => release(true));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.lastCall[0]).toBe('Segundo');
  });
  it('retains a recovery copy and blocks back when saving fails, then retries', async () => {
    const onSave = vi.fn().mockResolvedValue(false);
    const { onBack } = setup(onSave);
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Não perder' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos slides' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Falha ao salvar'));
    expect(onBack).not.toHaveBeenCalled();
    expect(localStorage.getItem('organizafyd:slides:tester:board-test')).toContain('Não perder');
    onSave.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos slides' }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(localStorage.getItem('organizafyd:slides:tester:board-test')).toBeNull();
  });
  it('uploads video and persists its durable source and storage path', async () => {
    const { onSave, onUpload } = setup();
    const input = document.querySelector('input[accept^="video/"]')!;
    const file = new File(['test video'], 'video.mp4', { type: 'video/mp4' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
    expect(onUpload).toHaveBeenCalledWith(file);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.lastCall[1].nodes[0].data).toMatchObject({ kind: 'video', src: 'https://example.com/a.mp4', storagePath: 'tester/slides/a.mp4' });
  });
  describe('what is dropped on the page', () => {
    const drop = (target: Element | Window, files: File[], data: Record<string, string> = {}) => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.assign(event, { clientX: 500, clientY: 350, dataTransfer: { files, types: [...(files.length ? ['Files'] : []), ...Object.keys(data)], getData: (type: string) => data[type] ?? '' } });
      fireEvent(target, event); return event;
    };
    const realFetch = globalThis.fetch;
    afterEach(() => { globalThis.fetch = realFetch; });
    it('takes an image dropped anywhere, even out of the panel', async () => {
      const { onUpload } = setup(), image = new File(['x'], 'foto.png', { type: 'image/png' });
      onUpload.mockResolvedValue({ src: 'https://example.com/foto.png', storagePath: 'tester/slides/foto.png' });
      expect(drop(document.body, [image]).defaultPrevented).toBe(true);
      await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(1));
      expect(onUpload).toHaveBeenCalledWith(image);
    });
    it('looks for the image when the other page only gives its address', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['x'], { type: 'image/jpeg' }) });
      const { onUpload } = setup();
      onUpload.mockResolvedValue({ src: 'https://example.com/foto.jpg', storagePath: 'tester/slides/foto.jpg' });
      drop(document.body, [], { 'text/html': '<img src="https://other.com/foto.jpg">', 'text/uri-list': 'https://other.com/foto.jpg' });
      await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(1));
      expect(fetch).toHaveBeenCalledWith('https://other.com/foto.jpg');
      expect(onUpload.mock.lastCall![0]).toMatchObject({ name: 'foto.jpg', type: 'image/jpeg' });
    });
    it('leaves alone a link for a text field and what is dragged from the page itself', () => {
      const { onUpload } = setup(), link = { 'text/uri-list': 'https://other.com/foto.jpg' };
      expect(drop(screen.getByLabelText('Título da apresentação'), [], link).defaultPrevented).toBe(false);
      fireEvent(window, new Event('dragstart'));
      expect(drop(document.body, [], link).defaultPrevented).toBe(false);
      fireEvent(window, new Event('dragend'));
      expect(onUpload).not.toHaveBeenCalled();
    });
  });
  it('shows how the conversion of a video goes, and lets it be cancelled', async () => {
    vi.mocked(prepare).mockImplementationOnce((_file, progress, signal) => new Promise((_, reject) => { progress(42); signal!.addEventListener('abort', () => reject(signal!.reason)); }));
    const { onUpload } = setup();
    fireEvent.change(document.querySelector('input[accept^="video/"]')!, { target: { files: [new File(['x'], 'iphone.mp4', { type: 'video/mp4' })] } });
    expect(await screen.findByText('Convertendo vídeo… 42%')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByText(/Convertendo vídeo/)).toBeNull());
    expect(onUpload).not.toHaveBeenCalled();
  });
  it('converts several videos at once, adds them in order, and does not hold back what is dropped later', async () => {
    const going: Record<string, { progress: (percent: number) => void; end: () => void; fail: () => void }> = {};
    vi.mocked(prepare).mockImplementation(async (file, progress) => file.type !== 'video/mp4' ? file : new Promise((resolve, reject) => { progress(0); going[file.name] = { progress, end: () => resolve(file), fail: () => reject(new Error('com defeito')) }; }));
    try {
      const { onUpload } = setup(), sent = () => onUpload.mock.calls.map(([file]) => file.name), input = (kind: string) => document.querySelector(`input[accept^="${kind}/"]`)!;
      const video = (name: string) => new File(['x'], name, { type: 'video/mp4' });
      fireEvent.change(input('video'), { target: { files: [video('1.mp4'), video('2.mp4'), video('3.mp4')] } });
      expect(await screen.findByText('Convertendo 3 vídeos… 0%')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Voltar aos slides' })).toBeDisabled();
      fireEvent.change(input('image'), { target: { files: [new File(['x'], 'foto.png', { type: 'image/png' })] } });
      await waitFor(() => expect(sent()).toEqual(['foto.png']));
      act(() => going['1.mp4'].progress(30));
      expect(screen.getByText('Convertendo 3 vídeos… 10%')).toBeVisible();
      // The second one is ready first, and waits for the first one. What is done still counts.
      await act(async () => going['2.mp4'].end());
      expect(screen.getByText('Convertendo 3 vídeos… 43%')).toBeVisible();
      expect(sent()).toEqual(['foto.png']);
      await act(async () => going['1.mp4'].end());
      await waitFor(() => expect(sent()).toEqual(['foto.png', '1.mp4', '2.mp4']));
      await act(async () => going['3.mp4'].fail());
      await waitFor(() => expect(screen.queryByText(/Convertendo/)).toBeNull());
      await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(3));
      expect(screen.getByRole('button', { name: 'Voltar aos slides' })).toBeEnabled();
    } finally { vi.mocked(prepare).mockReset(); }
  });
  it('converts a video that is already in the panel, in its place', async () => {
    const ready = new File(['h264'], 'iphone.mp4', { type: 'video/mp4' });
    vi.mocked(prepare).mockResolvedValueOnce(ready);
    const video: SlideNode = { ...text('v', 0), data: { kind: 'video', src: 'https://example.com/old.mp4', storagePath: 'tester/slides/old.mp4', name: 'iphone.mp4' } as SlideNode['data'] };
    const onSave = vi.fn().mockResolvedValue(true), onUpload = vi.fn().mockResolvedValue({ src: 'https://example.com/new.mp4', storagePath: 'tester/slides/new.mp4' }), onDownload = vi.fn().mockResolvedValue(new Blob(['h265']));
    render(<SlidesEditor row={{ ...row(), data: { ...emptySlides(), nodes: [video] } }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={onUpload} onDownload={onDownload} />);
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
    fireEvent.loadedData(document.querySelector('video')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Converter vídeo' }));
    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(ready));
    expect(onDownload.mock.lastCall![0]).toMatchObject({ storagePath: 'tester/slides/old.mp4' });
    await waitFor(() => expect(screen.queryByText('Enviando arquivo…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.lastCall![1].nodes[0]).toMatchObject({ id: 'v', position: { x: 0, y: 0 }, data: { src: 'https://example.com/new.mp4', storagePath: 'tester/slides/new.mp4' } });
  });
  it('restores an unsaved recovery draft without exposing another user’s draft', async () => {
    localStorage.setItem('organizafyd:slides:tester:board-test', JSON.stringify({ title: 'Recuperado', data: emptySlides(), at: Date.now() + 100000 }));
    setup();
    expect(screen.getByLabelText('Título da apresentação')).toHaveValue('Recuperado');
    cleanup();
    render(<SlidesEditor row={row()} userId="another-user" onSave={vi.fn().mockResolvedValue(true)} onBack={vi.fn()} onUpload={vi.fn()} />);
    expect(screen.getByLabelText('Título da apresentação')).toHaveValue('Apresentação');
  });
  it('edits in fullscreen without remounting and exits through the button or Escape', async () => {
    const { onSave } = setup();
    const canvas = screen.getByTestId('slides-editor');
    const previousOverflow = document.body.style.overflow;
    // With nothing to show yet, the tools are already there.
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(canvas).toHaveClass('is-fullscreen');
    expect(canvas).not.toHaveClass('is-presenting');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.change(await screen.findByLabelText('Texto do slide'), { target: { value: 'Editado em tela cheia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sair da tela cheia' }));
    expect(screen.getByTestId('slides-editor')).toBe(canvas);
    expect(screen.queryByLabelText('Texto do slide')).toBeNull();
    expect(canvas).not.toHaveClass('is-fullscreen');
    expect(document.body.style.overflow).toBe(previousOverflow);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes[0].data.text).toBe('Editado em tela cheia'));
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.keyDown(window, { key: 'e' });
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    // The first one only leaves the selected text.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(canvas).toHaveClass('is-fullscreen');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(canvas).not.toHaveClass('is-fullscreen');
    expect(document.body.style.overflow).toBe(previousOverflow);
  });

  it('undoes and redoes inserting a text block', async () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.blur(await screen.findByLabelText('Texto do slide'));
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Salvo'));
    // No save is needed if undo returned exactly to the original empty document.
    if (onSave.mock.calls.length) expect(onSave.mock.lastCall[1].nodes).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes).toHaveLength(1));
  });
  it('fits an existing portrait image and saves the dimensions across undo/redo', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    const original = row();
    original.data.nodes = [{ id: 'portrait', type: 'slide', position: { x: 0, y: 0 }, style: { width: 480, height: 300 }, data: { kind: 'image', src: 'https://example.com/portrait.jpg', name: 'Retrato', color: '#fff', background: 'transparent', fontSize: 24 } }];
    render(<SlidesEditor row={original} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} />);
    // Create a history entry before the original image has finished loading.
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    fireEvent.blur(await screen.findByLabelText('Texto do slide'));
    const image = screen.getByAltText('Retrato');
    Object.defineProperty(image, 'naturalWidth', { value: 1080 });
    Object.defineProperty(image, 'naturalHeight', { value: 1920 });
    fireEvent.load(image);
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const fitted = onSave.mock.lastCall[1].nodes[0];
    expect(fitted.width / fitted.height).toBeCloseTo(1080 / 1920);
    expect(fitted.data.naturalHeight).toBe(1920);
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes).toHaveLength(2));
    expect(onSave.mock.lastCall[1].nodes[0].style).toEqual(fitted.style);
  });

  it('adds each new element beside the previous one, on the same line', async () => {
    const { onSave } = setup();
    await write('Resumindo');
    fireEvent.click(screen.getByRole('button', { name: 'Emoji' }));
    fireEvent.change(screen.getByLabelText('Buscar emoji'), { target: { value: 'presente' } });
    fireEvent.click(screen.getByRole('button', { name: 'presente' }));
    const [text, emoji] = await savedNodes(onSave, 2);
    expect(emoji.data).toMatchObject({ kind: 'emoji', emoji: '1f381' });
    expect(emoji.position.x).toBe(text.position.x + text.width + 160);
    expect(emoji.position.y + emoji.height / 2).toBe(text.position.y + text.height / 2);
  });
  it('is only a free panel: there is nothing to create, choose or name besides what is in it', async () => {
    setup(undefined, [text('Um', 0), text('Dois', 3000)]);
    await screen.findByText('Dois');
    expect([...document.querySelectorAll('.react-flow__panel:not(.react-flow__attribution)')]).toEqual([]);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Mais opções' }), { key: 'Enter' });
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Imagem ou vídeo por link', 'Selecionar tudo', 'Como usar']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Como usar' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('O painel é livre');
    expect(document.body.innerHTML).not.toMatch(/\bcenas?\b|scene/i);
  });
  it('shows everything and goes back to where one was, without changing anything', async () => {
    const { onSave } = setup(undefined, [text('Um', 0), text('Dois', 9000)]);
    const button = screen.getByRole('button', { name: 'Ver tudo' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(window, { key: '0' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(onSave).not.toHaveBeenCalled();
  });
  it('leaves everything where it is when something is added and there is room', async () => {
    const { onSave } = setup(undefined, [text('Um', 0), text('Dois', 9000)]);
    await write('Novo');
    const [one, two, added] = await savedNodes(onSave, 3);
    expect([one.position, two.position]).toEqual([{ x: 0, y: 0 }, { x: 9000, y: 0 }]);
    expect(added.position).toEqual({ x: 560, y: 50 });
  });
  it('separates what is selected, to show one thing at a time', async () => {
    const { onSave } = setup(undefined, [text('Um', 0), text('Dois', 560)]);
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Separar para mostrar um de cada vez' }));
    expect((await savedNodes(onSave, 2)).map(n => n.position.x)).toEqual([0, 1600]);
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
  });
  it('does not keep a text that was left empty', async () => {
    const { onSave } = setup(undefined, [text('Um', 0)]);
    await write('  ');
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Outro' } });
    expect((await savedNodes(onSave, 1))[0].data.text).toBe('Um');
  });
  it('does not waste an undo on a step where nothing changed', async () => {
    const { onSave } = setup(undefined, [text('Um', 0)]);
    await write('Dois');
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.blur(await screen.findByLabelText('Texto do slide'));
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Outro' } });
    expect((await savedNodes(onSave, 1))[0].data.text).toBe('Um');
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect((await savedNodes(onSave, 2))[1].data.text).toBe('Dois');
  });
  it('sends files added while another one is on its way, and does not interrupt who is writing', async () => {
    const { onSave, onUpload } = setup();
    const waiting: (() => void)[] = [], file = (name: string) => new File(['x'], name, { type: 'image/png' });
    onUpload.mockImplementation((f: File) => new Promise(resolve => { waiting.push(() => resolve({ src: `https://example.com/${f.name}`, storagePath: `tester/slides/${f.name}` })); }));
    const input = document.querySelector('input[accept^="image/"]')!;
    fireEvent.change(input, { target: { files: [file('a.png'), file('b.png')] } });
    fireEvent.change(input, { target: { files: [file('c.png')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    const writing = await screen.findByLabelText('Texto do slide');
    for (let i = 0; i < 3; i++) { await waitFor(() => expect(waiting).toHaveLength(i + 1)); await act(async () => waiting[i]()); }
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(4));
    expect(screen.getByLabelText('Texto do slide')).toBe(writing);
    fireEvent.blur(writing);
    expect((await savedNodes(onSave, 4)).slice(1).map(n => n.data.name)).toEqual(['a.png', 'b.png', 'c.png']);
  });
  it('shows one thing after the other in the full screen, with the keyboard and nothing else on screen', async () => {
    localStorage.setItem('organizafyd:slides:tools-found', '1');
    const { onSave } = setup(undefined, [text('Um', 0), text('Dois', 3000), text('junto', 3500), text('Três', 6000)]);
    const canvas = screen.getByTestId('slides-editor');
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(canvas).toHaveClass('is-presenting', 'is-fullscreen');
    expect(screen.queryByRole('button', { name: 'Texto' })).toBeNull();
    expect(document.querySelector('.slides-header')).toBeNull();
    expect(within(canvas).queryAllByRole('button')).toHaveLength(0);
    expect(within(canvas).queryAllByRole('toolbar')).toHaveLength(0);
    expect(document.querySelector('.react-flow__panel:not(.react-flow__attribution)')).toBeNull();
    expect(document.body).toHaveClass('slides-presenting');
    expect(screen.getByText('1 / 3')).toHaveClass('sr-only');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 3')).toBeVisible();
    fireEvent.keyDown(window, { key: 'PageDown' });
    expect(screen.getByText('3 / 3')).toBeVisible();
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByText('3 / 3')).toBeVisible();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('2 / 3')).toBeVisible();
    fireEvent.keyDown(window, { key: '0' });
    expect(screen.getByText('Tudo')).toHaveClass('sr-only');
    fireEvent.keyDown(window, { key: 'Home' });
    expect(screen.getByText('1 / 3')).toBeVisible();
    fireEvent.keyDown(window, { key: 'Delete' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('slides-editor')).toBe(canvas);
    expect(canvas).not.toHaveClass('is-presenting');
    expect(document.body).not.toHaveClass('slides-presenting');
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Outro' } });
    expect(await savedNodes(onSave, 4)).toHaveLength(4);
  });
  it('never moves the slide with a click in the full screen: not on the panel, not on an element, not with everything on screen', async () => {
    const camera = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform, pass = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)));
    /** Click everywhere, once and twice, and wait enough for the camera to be somewhere else if it had left. */
    const clicks = async (names: string[]) => {
      const before = camera(), step = document.querySelector('.slides-step')!.textContent;
      for (const target of [document.querySelector('.react-flow__pane')!, ...names.map(name => screen.getByText(name))]) for (const detail of [1, 2]) fireEvent.click(target, { detail, clientX: 500, clientY: 350 });
      await pass(120);
      expect(camera()).toBe(before); expect(document.querySelector('.slides-step')).toHaveTextContent(step!);
    };
    const names = ['Um', 'Dois', 'Três'], { unmount } = setup(undefined, names.map((name, i) => text(name, i * 3000)));
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })); await pass(50);
    await clicks(names);
    fireEvent.keyDown(window, { key: 'ArrowRight' }); await pass(800);
    expect(document.querySelector('.slides-step')).toHaveTextContent('2 / 3'); await clicks(names);
    fireEvent.keyDown(window, { key: '0' }); await pass(800);
    expect(document.querySelector('.slides-step')).toHaveTextContent('Tudo'); await clicks(names);
    fireEvent.keyDown(window, { key: 'End' }); await pass(800);
    expect(document.querySelector('.slides-step')).toHaveTextContent('3 / 3'); await clicks(names);
    unmount();
    // Everything close together, where a click used to show one of them up close.
    setup(undefined, names.map((name, i) => text(name, i * 450)));
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })); await pass(50);
    expect(document.querySelector('.slides-step')).toHaveTextContent('1 / 1'); await clicks(names);
  }, 15000);
  it('zooms the slide with the keyboard in the full screen, instead of the whole page', async () => {
    setup(); await write('Um');
    const press = (key: string, extra = {}) => { const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }); window.dispatchEvent(event); return event.defaultPrevented; };
    expect(press('+', { ctrlKey: true })).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(press('+')).toBe(true);
    expect(press('=', { ctrlKey: true })).toBe(true);
    expect(press('-', { ctrlKey: true })).toBe(true);
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
  });
  it('has a single button for the full screen, and nothing else to present', async () => {
    setup(undefined, [text('Um', 0)]);
    expect(within(screen.getByTestId('slides-editor')).getAllByRole('button').filter(b => /tela cheia|apresentar/i.test(`${b.textContent} ${b.title}`)).map(b => b.textContent)).toEqual(['Tela cheia']);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Mais opções' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Como usar' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Para editar em tela cheia');
    expect(document.body.innerHTML).not.toMatch(/apresentar/i);
  });
  it('edits in the full screen: the tools come and go, and what is on screen does not move', async () => {
    const { onSave } = setup(undefined, [text('Um', 0), text('Dois', 3000)]);
    const canvas = screen.getByTestId('slides-editor'), view = () => document.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform;
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    await act(() => new Promise(requestAnimationFrame));
    const before = view();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(canvas).toHaveClass('is-fullscreen');
    expect(canvas).not.toHaveClass('is-presenting');
    expect(document.body).not.toHaveClass('slides-presenting');
    for (const name of ['Texto', 'Imagem', 'Vídeo', 'Emoji', 'Desenhar', 'Logo', 'Desfazer', 'Esconder ferramentas', 'Sair da tela cheia']) expect(screen.getByRole('button', { name })).toBeVisible();
    expect(view()).toBe(before);
    fireEvent.doubleClick(screen.getByText('Um'));
    const field = await screen.findByLabelText('Texto do slide');
    // A letter that is being written is not a shortcut.
    fireEvent.keyDown(field, { key: 'e' }); fireEvent.keyDown(field, { key: 'f' });
    expect(canvas).toHaveClass('is-fullscreen');
    expect(canvas).not.toHaveClass('is-presenting');
    fireEvent.change(field, { target: { value: 'Corrigido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Esconder ferramentas' }));
    expect(canvas).toHaveClass('is-presenting');
    expect(screen.getByText('Corrigido')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Texto' })).toBeNull();
    fireEvent.keyDown(window, { key: 'e' });
    expect(canvas).not.toHaveClass('is-presenting');
    fireEvent.keyDown(window, { key: 'e' });
    expect(canvas).toHaveClass('is-presenting');
    fireEvent.keyDown(window, { key: 'f' });
    expect(canvas).not.toHaveClass('is-fullscreen');
    // On the page there are no tools to hide.
    fireEvent.keyDown(window, { key: 'e' });
    expect(canvas).not.toHaveClass('is-fullscreen');
    expect((await savedNodes(onSave, 2))[0].data.text).toBe('Corrigido');
  });
  it('keeps all the videos on mute, in every presentation and after closing, until it is turned off', async () => {
    const video = (id: string, x: number): SlideNode => ({ ...text(id, x), data: { ...text(id, x).data, kind: 'video', src: `https://example.com/${id}.mp4` } });
    const muted = () => [...document.querySelectorAll('video')].map(v => v.muted), mute = () => screen.getByRole('button', { name: 'Mudo' });
    const first = setup(undefined, [video('a', 0), video('b', 3000), text('Um', 6000)]);
    expect(muted()).toEqual([false, false]); expect(mute()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(mute());
    expect(muted()).toEqual([true, true]); expect(mute()).toHaveAttribute('aria-pressed', 'true');
    // The same in the full screen, with a button among the others or with the keyboard.
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(muted()).toEqual([true, true]); expect(within(screen.getByRole('toolbar', { name: 'Tela cheia' })).getByRole('button', { name: 'Mudo' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(window, { key: 'm' }); expect(muted()).toEqual([false, false]);
    fireEvent.keyDown(window, { key: 'M' }); expect(muted()).toEqual([true, true]);
    fireEvent.keyDown(window, { key: 'm', repeat: true }); expect(muted()).toEqual([true, true]);
    first.unmount(); expect(first.onSave).not.toHaveBeenCalled();
    const second = setup(undefined, [video('c', 0)]);
    expect(muted()).toEqual([true]); expect(mute()).toHaveAttribute('aria-pressed', 'true');
    await write('mmm'); expect(muted()).toEqual([true]);
    fireEvent.click(mute()); expect(muted()).toEqual([false]);
    second.unmount(); setup();
    expect(mute()).toHaveAttribute('aria-pressed', 'false');
  });
  it('does not press a button with the touch that only made it appear', async () => {
    const node = text('a', 0);
    setup(undefined, [{ ...node, data: { ...node.data, kind: 'video', src: 'https://example.com/a.mp4' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }), { detail: 1 }), muted = () => document.querySelector('video')!.muted;
    // Nor does it stay chosen, for the space bar to press it.
    screen.getByRole('button', { name: 'Mudo' }).focus(); press('Mudo'); expect(document.body).toHaveFocus();
    press('Editar'); press('Sair');
    expect(muted()).toBe(false); expect(screen.getByTestId('slides-editor')).toHaveClass('is-presenting');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Mudo' })); press('Mudo');
    expect(muted()).toBe(true);
  });
  it('has nothing about sound among the buttons of the full screen when there is no video', async () => {
    setup(undefined, [text('Um', 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }));
    expect(within(screen.getByRole('toolbar', { name: 'Tela cheia' })).getAllByRole('button').map(b => b.textContent)).toEqual(['Editar', 'Sair']);
  });
  it('ignores the second half of a double click on a button that changed what is under the mouse', async () => {
    setup(undefined, [text('Um', 0), text('Dois', 3000)]);
    const canvas = screen.getByTestId('slides-editor'), press = (name: string, detail: number) => { const button = screen.getByRole('button', { name }); fireEvent.pointerDown(button); fireEvent.click(button, { detail }); };
    press('Tela cheia', 1); press('Editar', 1); press('Sair da tela cheia', 2);
    expect(canvas).toHaveClass('is-fullscreen');
    press('Sair da tela cheia', 1);
    expect(canvas).not.toHaveClass('is-fullscreen');
    press('Tela cheia', 2);
    expect(canvas).not.toHaveClass('is-fullscreen');
  });
  it('starts the full screen from what is being looked at', async () => {
    setup(undefined, [text('Um', 0), text('Dois', 3000), text('Três', 6000)]);
    fireEvent.keyDown(window, { key: 'End' });
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Home' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
  });
  it('points at the tools of the full screen only until they were used once', async () => {
    setup(undefined, [text('Um', 0)]);
    const button = () => screen.queryByRole('button', { name: 'Editar' });
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(window, { key: 'f' });
      expect(button()).toBeVisible();
      act(() => { vi.advanceTimersByTime(5000); });
      expect(button()).toBeNull();
      fireEvent.keyDown(window, { key: 'f' }); fireEvent.keyDown(window, { key: 'f' });
      fireEvent.click(button()!);
      fireEvent.keyDown(window, { key: 'e' });
      expect(button()).toBeNull();
      // Then they show when the mouse goes to the top, and leave when it stops or goes away.
      const mouse = (x: number, y: number) => act(() => { window.dispatchEvent(new MouseEvent('pointermove', { screenX: x, screenY: y, clientX: x, clientY: y })); });
      mouse(500, 300); mouse(510, 310);
      expect(button()).toBeNull();
      mouse(700, 20);
      expect(button()).toBeVisible();
      mouse(700, 200);
      expect(button()).toBeNull();
      mouse(700, 20); act(() => { vi.advanceTimersByTime(3000); });
      expect(button()).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  describe('with a browser that has the full screen', () => {
    let element: Element | null = null;
    const change = (to: Element | null) => act(() => { element = to; document.dispatchEvent(new Event('fullscreenchange')); });
    const ask = vi.fn(async () => change(document.documentElement)), exit = vi.fn(async () => change(null));
    beforeEach(() => { element = null; ask.mockClear(); exit.mockClear(); Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element }); Object.assign(document.documentElement, { requestFullscreen: ask }); Object.assign(document, { exitFullscreen: exit }); });
    afterEach(() => { cleanup(); for (const [target, key] of [[document, 'fullscreenElement'], [document, 'exitFullscreen'], [document.documentElement, 'requestFullscreen']] as const) Reflect.deleteProperty(target, key); });
    const start = async () => {
      const all = setup(undefined, [text('Um', 0)]), canvas = screen.getByTestId('slides-editor');
      fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })); await act(async () => {});
      expect(element).toBe(document.documentElement);
      return { ...all, canvas };
    };
    it('leaves with the browser, which takes the Escape key for itself, and keeps what was being written', async () => {
      const { canvas, onSave } = await start();
      fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
      fireEvent.doubleClick(screen.getByText('Um'));
      fireEvent.change(await screen.findByLabelText('Texto do slide'), { target: { value: 'Pela metade' } });
      change(null);
      expect(canvas).not.toHaveClass('is-fullscreen');
      expect(screen.queryByLabelText('Texto do slide')).toBeNull();
      expect((await savedNodes(onSave, 1))[0].data.text).toBe('Pela metade');
      expect(exit).not.toHaveBeenCalled();
    });
    it('gives the screen back when it leaves or is closed', async () => {
      const { unmount } = await start();
      fireEvent.keyDown(window, { key: 'f' });
      expect(element).toBeNull();
      fireEvent.keyDown(window, { key: 'f' }); await act(async () => {});
      expect(element).not.toBeNull();
      unmount();
      expect(element).toBeNull();
    });
    it('goes on editing after a file is chosen, which takes the browser out of the full screen', async () => {
      const { canvas } = await start();
      const press = async (target: Element | Window, key?: string) => { if (key) fireEvent.keyDown(target, { key }); else { fireEvent.pointerUp(target); fireEvent.click(target as Element); } await act(() => new Promise(r => setTimeout(r))); };
      fireEvent.keyDown(window, { key: 'e' }); ask.mockClear();
      await press(screen.getByRole('button', { name: 'Imagem' })); change(null);
      expect(canvas).toHaveClass('is-fullscreen');
      expect(screen.getByRole('button', { name: 'Texto' })).toBeVisible();
      expect(ask).not.toHaveBeenCalled();
      // Choosing again is not the time to go back.
      await press(screen.getByRole('button', { name: 'Vídeo' }));
      expect(ask).not.toHaveBeenCalled();
      await press(document.querySelector('.react-flow__pane')!);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(element).not.toBeNull();
      await press(document.querySelector('.react-flow__pane')!);
      expect(ask).toHaveBeenCalledTimes(1);
      // From then on, leaving is leaving again.
      change(null);
      expect(canvas).not.toHaveClass('is-fullscreen');
    });
    it('can leave right after choosing a file', async () => {
      const { canvas } = await start();
      fireEvent.keyDown(window, { key: 'e' });
      fireEvent.click(screen.getByRole('button', { name: 'Imagem' })); change(null); ask.mockClear();
      const button = screen.getByRole('button', { name: 'Sair da tela cheia' });
      fireEvent.pointerUp(button); fireEvent.click(button); await act(() => new Promise(r => setTimeout(r)));
      expect(canvas).not.toHaveClass('is-fullscreen');
      expect(ask).not.toHaveBeenCalled();
    });
  });
  it('does not disturb the full screen with a file that arrives late', async () => {
    let arrive = (_: { src: string; storagePath: string }) => {};
    const onSave = vi.fn().mockResolvedValue(true), onUpload = vi.fn(() => new Promise<{ src: string; storagePath: string }>(resolve => { arrive = resolve; }));
    render(<SlidesEditor row={{ ...row(), data: { ...emptySlides(), nodes: [text('Um', 0)] } }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={onUpload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })); await act(() => new Promise(requestAnimationFrame)); fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(document.querySelector('input[accept^="video/"]')!, { target: { files: [new File(['x'], 'a.mp4', { type: 'video/mp4' })] } });
    await waitFor(() => expect(onUpload).toHaveBeenCalled());
    fireEvent.keyDown(window, { key: 'e' });
    const view = document.querySelector<HTMLElement>('.react-flow__viewport')!, before = view.style.transform;
    await act(async () => arrive({ src: 'https://example.com/a.mp4', storagePath: 'tester/slides/a.mp4' }));
    act(() => { document.querySelector('video')?.dispatchEvent(new Event('error')); });
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(2), { timeout: 4000 });
    expect(screen.getByTestId('slides-editor')).toHaveClass('is-presenting');
    expect(document.querySelector('.react-flow__node.selected')).toBeNull();
    expect(view.style.transform).toBe(before);
  });
  it('groups the logos, finds them by other names and lets only the plain ones change color', async () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Logo' }));
    expect(within(screen.getByRole('region', { name: 'Redes sociais' })).getByRole('button', { name: 'TikTok' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Vendas e pagamentos' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Buscar logos'), { target: { value: 'zap' } });
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Buscar logos'), { target: { value: 'site' } });
    fireEvent.click(screen.getByRole('button', { name: 'Site' }));
    fireEvent.change(await screen.findByLabelText('Cor do conteúdo'), { target: { value: '#0088cc' } });
    expect((await savedNodes(onSave, 1))[0].data).toMatchObject({ kind: 'logo', icon: 'website', color: '#0088cc' });
  });
  it('draws by hand and keeps the strokes of an arrow as one element', async () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Desenhar' }));
    const area = screen.getByLabelText('Área para desenhar');
    Object.assign(area, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
    const stroke = (...points: number[][]) => {
      const event = (type: string, [clientX, clientY]: number[]) => { const e = new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY }); Object.assign(e, { pointerId: 1, isPrimary: true }); fireEvent(area, e); };
      event('pointerdown', points[0]); points.slice(1).forEach(p => event('pointermove', p)); event('pointerup', points[points.length - 1]);
    };
    stroke([100, 100], [200, 102], [300, 100]);
    stroke([270, 80], [300, 100], [270, 120]);
    fireEvent.click(screen.getByRole('button', { name: 'Vermelho' }));
    stroke([310, 90], [320, 95]);
    const [arrow, red] = await savedNodes(onSave, 2);
    expect(arrow.data).toMatchObject({ kind: 'drawing', color: '#ffffff' });
    expect(arrow.data.path.match(/M/g)).toHaveLength(2);
    expect(red.data.color).toBe('#ff3b30');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Área para desenhar')).toBeNull();
  });
  it('pastes text and images, and copies elements', async () => {
    const { onSave, onUpload } = setup();
    onUpload.mockResolvedValue({ src: 'https://example.com/a.png', storagePath: 'tester/slides/a.png' });
    const store: Record<string, string> = {};
    const clipboard = (type: string, files: File[] = []) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clipboardData: { files, getData: (t: string) => store[t] ?? '', setData: (t: string, v: string) => { store[t] = v; } } }); act(() => { window.dispatchEvent(e); }); };
    store['text/plain'] = 'Colado';
    clipboard('paste');
    expect(await screen.findByText('Colado')).toBeVisible();
    clipboard('copy'); clipboard('paste');
    const [first, second] = await savedNodes(onSave, 2);
    expect(second.data).toEqual(first.data);
    expect(second.id).not.toBe(first.id);
    for (const key of Object.keys(store)) delete store[key];
    clipboard('paste', [new File(['x'], 'print.png', { type: 'image/png' })]);
    expect((await savedNodes(onSave, 3))[2].data).toMatchObject({ kind: 'image', storagePath: 'tester/slides/a.png' });
  });
  it('does not save a presentation that was only opened and looked at', async () => {
    const { onSave } = setup();
    await write('Um');
    const nodes = await savedNodes(onSave, 1), calls = onSave.mock.calls.length;
    cleanup();
    render(<SlidesEditor row={{ ...row(), data: { ...emptySlides(), nodes } }} userId="tester" onSave={onSave} onBack={vi.fn()} onUpload={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver tudo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await act(async () => {});
    expect(onSave).toHaveBeenCalledTimes(calls);
  });
});
