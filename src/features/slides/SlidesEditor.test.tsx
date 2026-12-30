import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScreen, panel, row, savedNodes, setup, write } from './testing';
import { emptySlides } from './types';

beforeAll(fakeScreen);
beforeEach(() => localStorage.clear());
afterEach(() => cleanup());
describe('SlidesEditor interaction and persistence', () => {
  it('preserves imported background and grid preferences after editing and saving', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    setup(onSave, row({ background: '#123456', showGrid: false }));
    expect(document.querySelector('.react-flow__background')).toBeNull();
    expect(document.querySelector('.scene-frame')).toHaveStyle({ background: '#123456' });
    fireEvent.change(screen.getByLabelText('Título da apresentação'), { target: { value: 'Título editado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.lastCall[1]).toMatchObject({ background: '#123456', showGrid: false });
  });

  it('adds a searchable logo in fullscreen, saves it and restores its identity after reopening', async () => {
    const { onSave, unmount } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar em tela cheia' }));
    fireEvent.click(screen.getByRole('button', { name: 'Logo' }));
    fireEvent.change(screen.getByLabelText('Buscar logos'), { target: { value: 'telegram' } });
    expect(screen.queryByRole('button', { name: 'Instagram' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Telegram' }));
    expect(await screen.findByRole('img', { name: 'Telegram' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Telegram' })).toHaveAttribute('src', '/logos/telegram.svg');
    expect(screen.queryByLabelText('Cor do conteúdo')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const data = onSave.mock.lastCall[1];
    expect(data.nodes[0].data).toMatchObject({ kind: 'logo', icon: 'telegram', background: 'transparent' });
    unmount();
    setup(onSave, row(data));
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
    setup(onSave, row(data));
    expect(await panel().findByText('Minha ideia')).toBeVisible();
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
  it('restores an unsaved recovery draft without exposing another user’s draft', async () => {
    localStorage.setItem('organizafyd:slides:tester:board-test', JSON.stringify({ title: 'Recuperado', data: emptySlides(), at: Date.now() + 100000 }));
    setup();
    expect(screen.getByLabelText('Título da apresentação')).toHaveValue('Recuperado');
    cleanup();
    setup(undefined, row(), 'another-user');
    expect(screen.getByLabelText('Título da apresentação')).toHaveValue('Apresentação');
  });
  it('edits in fullscreen without remounting and exits through the button or Escape', async () => {
    const { onSave } = setup();
    const canvas = screen.getByTestId('slides-editor');
    const previousOverflow = document.body.style.overflow;
    fireEvent.click(screen.getByRole('button', { name: 'Editar em tela cheia' }));
    expect(canvas).toHaveClass('is-fullscreen');
    expect(canvas).not.toHaveClass('is-presenting');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Texto' }));
    const text = await screen.findByLabelText('Texto do slide');
    fireEvent.change(text, { target: { value: 'Editado em tela cheia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sair da edição em tela cheia' }));
    expect(screen.getByTestId('slides-editor')).toBe(canvas);
    expect(screen.getByLabelText('Texto do slide')).toBe(text);
    expect(canvas).not.toHaveClass('is-fullscreen');
    expect(document.body.style.overflow).toBe(previousOverflow);
    fireEvent.blur(text);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await waitFor(() => expect(onSave.mock.lastCall[1].nodes[0].data.text).toBe('Editado em tela cheia'));
    fireEvent.click(screen.getByRole('button', { name: 'Editar em tela cheia' }));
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
    setup(onSave, original);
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
    expect(await panel().findByText('Colado')).toBeVisible();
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
    setup(onSave, row({ nodes, scenes: [{ id: 'a' }, { id: 'b' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver tudo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir cena 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar agora' }));
    await act(async () => {});
    expect(onSave).toHaveBeenCalledTimes(calls);
  });
});
