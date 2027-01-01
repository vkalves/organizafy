import { describe, expect, it } from 'vitest';
import { readLook, splitVideo } from './convert-video';

const frames = (count: number, fps = 30) => Array.from({ length: count }, (_, i) => i / fps);
const every = (list: number[], step: number) => list.filter((_, i) => i % step === 0);
/** Each frame is in one part only, in order, and each part starts reading where it can. */
function check(parts: ReturnType<typeof splitVideo>, all: number[], keys: number[]) {
  const shown = parts.map(({ from = -Infinity, to = Infinity }) => all.filter(time => time >= from && time < to));
  expect(shown.flat()).toEqual(all);
  expect(parts.map(part => part.frames)).toEqual(shown.map(part => part.length));
  for (const [i, { seek }] of parts.entries()) { expect(keys).toContain(seek); expect(seek).toBeLessThanOrEqual(shown[i][0]); }
}

describe('splitting a video to convert its parts at the same time', () => {
  it('cuts where nothing has to be read twice, when there are enough places', () => {
    const all = frames(600), keys = every(all, 30), parts = splitVideo({ frames: all, keys }, 4);
    check(parts, all, keys);
    expect(parts.length).toBeGreaterThanOrEqual(4);
    expect(parts.every(part => part.from === undefined || part.seek === part.from)).toBe(true);
  });
  it('cuts in the middle when there are few places, with shorter parts where more has to be read', () => {
    const all = frames(300), keys = [0], parts = splitVideo({ frames: all, keys }, 4);
    check(parts, all, keys);
    expect(parts).toHaveLength(4);
    expect(parts.map(part => part.frames)).toEqual(parts.map(part => part.frames).sort((a, b) => b - a));
  });
  it.each([[61, 1], [250, 90], [1000, 250], [1800, 7], [999, 400]])('never loses a frame: %i frames, a start every %i', (count, step) => {
    const all = frames(count, 29.97), keys = every(all, step);
    for (const workers of [2, 3, 4, 8]) { const parts = splitVideo({ frames: all, keys }, workers); check(parts, all, keys); }
  });
  it('leaves whole what is short, has no times or cannot be read from the start', () => {
    expect(splitVideo({ frames: frames(40), keys: [0] }, 4)).toEqual([]);
    expect(splitVideo({ frames: [], keys: [] }, 4)).toEqual([]);
    expect(splitVideo({ frames: frames(300), keys: [1] }, 4)).toEqual([]);
    expect(splitVideo({ frames: frames(300), keys: [0] }, 1)).toEqual([]);
  });
});
describe('what ffprobe tells', () => {
  const said = ["Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/in/video':", '  Duration: 00:01:02.50, start: 0.000000, bitrate: 8120 kb/s', '  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv, bt709), 1080x1920, 7992 kb/s, 30 fps', '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo'];
  it('reads the times in the order they show', () => {
    expect(readLook([...said, '0.000000,K__', '0.100000,___', '0.033333,___', '0.066667,K_', ''])).toEqual({ picture: true, sound: 'aac', size: 1080 * 1920, seconds: 62.5, frames: [0, .033333, .066667, .1], keys: [0, .066667] });
  });
  it('does not split a video whose times are not known, or that has no picture', () => {
    expect(readLook([...said, '0.000000,K__', 'N/A,___'])).toMatchObject({ picture: true, frames: [], keys: [] });
    expect(readLook([said[0], said[1], said[3]])).toMatchObject({ picture: false, sound: 'aac', frames: [] });
    expect(readLook(['/in/video: Invalid data found when processing input'])).toMatchObject({ picture: false, sound: undefined });
  });
});
