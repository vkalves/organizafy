import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertVideo } from '@/lib/convert-video';
import { draggedAddress, fileAt, kindOf, prepare } from './incoming';

vi.mock('@/lib/convert-video', () => ({ convertVideo: vi.fn() }));
const converted = new File(['h264'], 'video.mp4', { type: 'video/mp4' });
beforeEach(() => { vi.mocked(convertVideo).mockReset().mockResolvedValue(converted); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const file = (name: string, type = '') => new File(['x'], name, { type });
/** A browser that answers this about any video. */
function browser(event: 'onloadeddata' | 'onloadedmetadata' | 'onerror', videoWidth = 0) {
  Object.assign(URL, { createObjectURL: () => 'blob:video', revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(videoWidth);
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLVideoElement) { queueMicrotask(() => this[event]?.(new Event('x'))); });
}
const dragged = (data: Record<string, string>) => ({ getData: (type: string) => data[type] ?? '' }) as unknown as DataTransfer;

describe('files that come into the slides', () => {
  it('knows images and videos by the name when the computer does not say what they are', () => {
    expect([file('a.jfif'), file('a.HEIC'), file('a', 'image/png')].map(kindOf)).toEqual(['image', 'image', 'image']);
    expect([file('a.mkv'), file('a.MOV'), file('a', 'video/x-matroska')].map(kindOf)).toEqual(['video', 'video', 'video']);
    expect([file('a.pdf', 'application/pdf'), file('a')].map(kindOf)).toEqual([null, null]);
  });
  it('leaves alone what already opens everywhere', async () => {
    browser('onloadeddata', 1920);
    const video = file('a.mp4', 'video/mp4'), image = file('a.png', 'image/png');
    expect(await prepare(video, vi.fn())).toBe(video);
    expect(await prepare(image, vi.fn())).toBe(image);
    expect(convertVideo).not.toHaveBeenCalled();
  });
  it.each([['only plays the sound', 'onloadedmetadata'], ['does not open', 'onerror']] as const)('converts an MP4 that the browser %s', async (_, event) => {
    browser(event);
    const video = file('iphone.mp4', 'video/mp4'), progress = vi.fn(), stop = new AbortController();
    expect(await prepare(video, progress, stop.signal)).toBe(converted);
    expect(convertVideo).toHaveBeenCalledWith(video, 'iphone.mp4', progress, stop.signal);
    expect(progress).toHaveBeenCalledWith(0);
  });
  it('converts kinds of video that not every browser opens, without asking this one', async () => {
    browser('onloadeddata', 1920);
    expect(await prepare(file('a.mkv', 'video/x-matroska'), vi.fn())).toBe(converted);
  });
  it('finds the address of an image dragged from another page', () => {
    expect(draggedAddress(dragged({ 'text/html': '<meta><a href="https://a.com/page"><img src="https://a.com/foto.jpg"></a>', 'text/uri-list': 'https://a.com/page' }))).toBe('https://a.com/foto.jpg');
    expect(draggedAddress(dragged({ 'text/uri-list': '# comment\r\nhttps://a.com/foto.jpg' }))).toBe('https://a.com/foto.jpg');
    expect(draggedAddress(dragged({}))).toBe('');
  });
  it('takes only images and videos from an address', async () => {
    const answer = (type: string, ok = true) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, blob: async () => new Blob(['x'], { type }) }));
    answer('image/jpeg');
    expect(await fileAt('https://a.com/fotos/praia.jpg?w=300')).toMatchObject({ name: 'praia.jpg', type: 'image/jpeg' });
    expect(await fileAt('data:image/jpeg;base64,eA==')).toMatchObject({ name: 'imagem.jpeg' });
    answer('text/html'); await expect(fileAt('https://a.com/page')).rejects.toThrow();
    answer('image/jpeg', false); await expect(fileAt('https://a.com/foto.jpg')).rejects.toThrow();
  });
});
