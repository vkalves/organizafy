import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VideoSlide } from './VideoSlide';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
describe('video loading and drag area', () => {
  it('loads the first frame and can be dragged from anywhere but the player controls', () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    expect(player).toHaveAttribute('preload', 'auto');
    expect(player).toHaveClass('nodrag', 'nopan');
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
  it('explains unsupported codecs and provides a reload button', () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    Object.defineProperty(player, 'error', { value: { code: 4 } });
    fireEvent.error(player);
    expect(screen.getByRole('status')).toHaveTextContent('H.264');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(load).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando vídeo');
  });
  it('detects files with duration but no decodable video track', () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    fireEvent.loadedData(screen.getByLabelText('Vídeo do slide'));
    expect(screen.getByRole('status')).toHaveTextContent('não contém uma imagem de vídeo');
  });
  it('takes the drag area away during presentation without remounting the video', () => {
    const { rerender } = render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide');
    rerender(<VideoSlide src="https://example.com/video.mp4" presenting />);
    expect(screen.queryByTestId('video-drag-area')).toBeNull();
    expect(screen.getByLabelText('Vídeo do slide')).toBe(player);
  });
  it('plays with a double click while editing and can still be dragged when the file fails', () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting={false} />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement, play = vi.spyOn(player, 'play').mockResolvedValue();
    fireEvent.click(screen.getByTestId('video-drag-area'));
    expect(play).not.toHaveBeenCalled();
    fireEvent.doubleClick(screen.getByTestId('video-drag-area'));
    expect(play).toHaveBeenCalledOnce();
    fireEvent.error(player);
    expect(screen.getByRole('status')).not.toHaveClass('nodrag');
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toHaveClass('nodrag');
  });
  it('shows only the picture while presenting and plays or pauses with a click', () => {
    render(<VideoSlide src="https://example.com/video.mp4" presenting />);
    const player = screen.getByLabelText('Vídeo do slide') as HTMLVideoElement;
    const play = vi.spyOn(player, 'play').mockResolvedValue(), pause = vi.spyOn(player, 'pause').mockImplementation(() => undefined);
    expect(player.controls).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(player);
    expect(play).toHaveBeenCalledOnce();
    vi.spyOn(player, 'paused', 'get').mockReturnValue(false);
    fireEvent.click(player);
    expect(pause).toHaveBeenCalledOnce();
    fireEvent.error(player);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
