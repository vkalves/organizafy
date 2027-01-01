import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoSlide } from './VideoSlide';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The video had its turn, and the browser was told where it is. */
const turn = () => pass(30);
const server = (answer: object) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 0, ...answer }));
describe('video loading and drag area', () => {
  it('loads the first frame and can be dragged from anywhere but the player controls', async () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    expect(player).not.toHaveAttribute('src'); await turn(); expect(player).toHaveAttribute('src', 'https://example.com/video.mp4');
    expect(player).toHaveAttribute('preload', 'auto');
    expect(player).toHaveClass('nodrag', 'nopan');
    // The wheel zooms the panel over the player too.
    expect(player).not.toHaveClass('nowheel');
    expect(screen.getByTestId('video-drag-area').closest('.nodrag')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando vídeo');
    Object.defineProperty(player, 'videoWidth', { value: 1920 });
    fireEvent.loadedData(player);
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('reports the video dimensions as soon as metadata is available', () => {
    const onDimensions = vi.fn();
    render(<VideoSlide src="https://example.com/portrait.mp4" presenting={false} onDimensions={onDimensions} />);
    const player = screen.getByLabelText('Vídeo do slide');
    Object.defineProperty(player, 'videoWidth', { value: 1080 });
    Object.defineProperty(player, 'videoHeight', { value: 1920 });
    fireEvent.loadedMetadata(player);
    expect(onDimensions).toHaveBeenCalledWith(1080, 1920);
  });
  it('explains unsupported codecs and provides a reload button', async () => {
    server({ type: 'opaqueredirect' });
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    Object.defineProperty(player, 'error', { value: { code: 4 } });
    await turn(); fireEvent.error(player);
    // The browser says the same when the server refuses a file, so it is asked for again before blaming the file.
    expect(screen.getByRole('status')).toHaveTextContent('Carregando vídeo');
    await pass(1000); fireEvent.error(player); await pass(2000); fireEvent.error(player);
    expect(screen.getByRole('status')).toHaveTextContent('H.265');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(screen.getByRole('status')).toHaveTextContent('Carregando vídeo');
    expect(player).not.toHaveAttribute('src'); await turn(); expect(player).toHaveAttribute('src');
  });
  it('offers to convert an MP4 whose picture the browser does not show', async () => {
    let finish = () => {};
    const onConvert = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const { rerender } = render(<VideoSlide src="https://example.com/video.mp4" presenting={false} onConvert={onConvert} />);
    // Only the sound of it plays, so it arrives without a size.
    await turn(); fireEvent.loadedData(screen.getByLabelText('Vídeo do slide'));
    expect(screen.getByRole('status')).toHaveTextContent('Ele pode ser MP4');
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Converter vídeo' }));
    expect(onConvert).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent('Convertendo o vídeo');
    expect(screen.queryByRole('button', { name: 'Converter vídeo' })).toBeNull();
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Converter vídeo' })).toBeVisible();
    rerender(<VideoSlide src="https://example.com/video.mp4" presenting onConvert={onConvert} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('explains at once what arrived and cannot be read', async () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    Object.defineProperty(player, 'error', { value: { code: 3 } });
    await turn(); fireEvent.error(player);
    expect(screen.getByRole('status')).toHaveTextContent('H.265');
  });
  it('says when the file no longer exists', async () => {
    server({ type: 'cors', status: 404 });
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    await turn(); fireEvent.error(screen.getByLabelText('Vídeo do slide')); await pass(1000);
    expect(screen.getByRole('status')).toHaveTextContent('não existe mais');
  });
  it('is asked for again by itself when it is refused, and plays as soon as it arrives if someone clicked on it', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    server({ type: 'cors', status: 503 });
    render(<VideoSlide src="https://example.com/video.mp4" presenting />);
    const player = screen.getByLabelText('Vídeo do slide');
    await turn(); fireEvent.error(player); await pass(3000);
    expect(player).not.toHaveAttribute('src');
    fireEvent.click(player); expect(play).not.toHaveBeenCalled(); await turn();
    expect(player).toHaveAttribute('src');
    Object.defineProperty(player, 'videoWidth', { value: 1920 }); fireEvent.loadedData(player);
    expect(play).toHaveBeenCalledOnce();
  });
  it('goes on from where it was when the connection fails in the middle', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {}); vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    server({ type: 'opaqueredirect' });
    render(<VideoSlide src="https://example.com/video.mp4" presenting />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement;
    await turn(); player.currentTime = 42;
    Object.defineProperty(player, 'error', { value: { code: 4 } }); fireEvent.error(player);
    player.currentTime = 0; await pass(1000); fireEvent.loadedMetadata(player);
    expect(player.currentTime).toBe(42);
  });
  it('downloads to the end only some of the videos, and of the others the beginning', () => {
    const { unmount } = render(<>{[1, 2, 3, 4, 5, 6].map(i => <VideoSlide key={i} name={`Vídeo ${i}`} src={`https://example.com/${i}.mp4`} presenting={false} />)}</>);
    expect(screen.getAllByLabelText(/^Vídeo \d/).map(v => v.getAttribute('preload'))).toEqual(['auto', 'auto', 'auto', 'auto', 'metadata', 'metadata']);
    unmount();
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    expect(screen.getByLabelText('Vídeo do slide')).toHaveAttribute('preload', 'auto');
  });
  it('gets a new address and goes on when the old one expires, without trying forever', async () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {}), play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    render(<VideoSlide src="https://example.com/video.mp4" presenting />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement;
    let failed: { code: number } | null = null;
    Object.defineProperty(player, 'readyState', { value: 1 });
    Object.defineProperty(player, 'error', { get: () => failed });
    const expire = () => { failed = { code: 2 }; fireEvent.error(player); };
    await turn(); fireEvent.play(player); player.currentTime = 42;
    expire();
    expect(load).toHaveBeenCalledTimes(1); expect(play).toHaveBeenCalledTimes(1); expect(player.currentTime).toBe(42);
    fireEvent.playing(player); expire(); expire(); expire();
    expect(load).toHaveBeenCalledTimes(3); expect(play).toHaveBeenCalledTimes(3);
    // From there on it takes its turn like the others, and a click makes it sooner.
    expect(player).not.toHaveAttribute('src');
    fireEvent.click(player); await turn();
    expect(player).toHaveAttribute('src');
    Object.defineProperty(player, 'videoWidth', { value: 1920 }); fireEvent.loadedMetadata(player); fireEvent.loadedData(player);
    expect(player.currentTime).toBe(42); expect(play).toHaveBeenCalledTimes(4);
  });
  it('does not start a paused video when its address expires', async () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {}), play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    Object.defineProperty(player, 'readyState', { value: 1 });
    await turn(); fireEvent.play(player); fireEvent.pause(player);
    Object.defineProperty(player, 'error', { value: { code: 2 } });
    fireEvent.error(player);
    expect(load).toHaveBeenCalledOnce(); expect(play).not.toHaveBeenCalled();
  });
  it('detects files with duration but no decodable video track', () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    fireEvent.loadedData(screen.getByLabelText('Vídeo do slide'));
    expect(screen.getByRole('status')).toHaveTextContent('não mostra a imagem deste vídeo');
  });
  it('takes the drag area away during presentation without remounting the video', () => {
    const { rerender } = render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    rerender(<VideoSlide src="https://example.com/video.mp4" presenting />);
    expect(screen.queryByTestId('video-drag-area')).toBeNull();
    expect(screen.getByLabelText('Vídeo do slide')).toBe(player);
  });
  it('plays with a double click while editing and can still be dragged when the file fails', async () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement, play = vi.spyOn(player, 'play').mockResolvedValue();
    await turn(); fireEvent.click(screen.getByTestId('video-drag-area'));
    expect(play).not.toHaveBeenCalled();
    fireEvent.doubleClick(screen.getByTestId('video-drag-area'));
    expect(play).toHaveBeenCalledOnce();
    Object.defineProperty(player, 'error', { value: { code: 3 } }); fireEvent.error(player);
    expect(screen.getByRole('status')).not.toHaveClass('nodrag');
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toHaveClass('nodrag');
  });
  it('has a sign while it is not playing: before the start, on pause and at the end', async () => {
    const shown = (presenting: boolean) => <VideoSlide src="https://example.com/video.mp4" presenting={presenting} />, sign = () => screen.queryByTestId('video-paused');
    const { rerender } = render(shown(true)), player = screen.getByLabelText('Vídeo do slide');
    await turn(); expect(sign()).toBeNull();
    Object.defineProperty(player, 'videoWidth', { value: 1920 }); fireEvent.loadedData(player);
    expect(sign()).not.toBeNull();
    fireEvent.play(player); expect(sign()).toBeNull();
    rerender(shown(false)); expect(sign()).toBeNull();
    fireEvent.pause(player); expect(sign()).not.toBeNull();
    rerender(shown(true)); expect(sign()).not.toBeNull();
    // What cannot be shown has its own message, and nothing at all while presenting.
    Object.defineProperty(player, 'error', { value: { code: 3 } }); fireEvent.error(player);
    expect(sign()).toBeNull();
  });
  it('plays with a click on the sign while editing, and a double click there does not pause it again', async () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText<HTMLVideoElement>('Vídeo do slide'), play = vi.spyOn(player, 'play').mockResolvedValue(), pause = vi.spyOn(player, 'pause').mockImplementation(() => undefined);
    await turn(); Object.defineProperty(player, 'videoWidth', { value: 1920 }); fireEvent.loadedData(player);
    const sign = screen.getByTestId('video-paused').firstElementChild!;
    expect(sign.closest('.nodrag')).toBeNull();
    fireEvent.click(sign, { shiftKey: true }); expect(play).not.toHaveBeenCalled();
    fireEvent.click(sign, { detail: 1 }); expect(play).toHaveBeenCalledOnce();
    vi.spyOn(player, 'paused', 'get').mockReturnValue(false);
    fireEvent.click(sign, { detail: 2 }); expect(pause).not.toHaveBeenCalled();
    fireEvent.play(player);
    fireEvent.doubleClick(screen.getByTestId('video-drag-area')); expect(pause).not.toHaveBeenCalled();
    await pass(1000); fireEvent.doubleClick(screen.getByTestId('video-drag-area')); expect(pause).toHaveBeenCalledOnce();
  });
  it('stays on mute while all the videos are, whatever its own controls say, and is then as it was before', () => {
    const shown = (muted: boolean) => <VideoSlide src="https://example.com/video.mp4" presenting={false} muted={muted} />;
    const { rerender } = render(shown(false)), player = screen.getByLabelText<HTMLVideoElement>('Vídeo do slide');
    /** What the controls of the browser do. */
    const control = (muted: boolean) => { player.muted = muted; fireEvent(player, new Event('volumechange')); };
    expect(player.muted).toBe(false);
    rerender(shown(true)); expect(player.muted).toBe(true);
    control(false); expect(player.muted).toBe(true);
    rerender(shown(false)); expect(player.muted).toBe(false);
    control(true); rerender(shown(true)); rerender(shown(false));
    expect(player.muted).toBe(true);
    control(false); expect(player.muted).toBe(false);
  });
  it('shows only the picture while presenting and plays or pauses with a click', async () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement;
    const play = vi.spyOn(player, 'play').mockResolvedValue(), pause = vi.spyOn(player, 'pause').mockImplementation(() => undefined);
    expect(player.controls).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    await turn(); fireEvent.click(player);
    expect(play).toHaveBeenCalledOnce();
    vi.spyOn(player, 'paused', 'get').mockReturnValue(false);
    fireEvent.click(player);
    expect(pause).toHaveBeenCalledOnce();
    fireEvent.error(player);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
