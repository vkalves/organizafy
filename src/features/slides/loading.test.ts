import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFile, takeTurn, type FileState } from './loading';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('files take turns', () => {
  it('asks for a few at a time, the closest first, and goes on as they arrive', () => {
    const started: number[] = [], end = new Map([9, 3, 7, 1, 8, 2, 6, 4, 5, 0].map(far => [far, takeTurn(() => far, () => started.push(far))]));
    vi.advanceTimersByTime(30);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    end.get(2)!();
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    // Out of the line, because it is no longer in the presentation.
    end.get(6)!(); end.get(2)!();
    expect(started).toHaveLength(6);
    end.get(0)!();
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 7]);
    end.forEach(stop => stop());
  });
  it('goes on to what is in front of the person now', () => {
    let far = [0, 1, 2, 3, 4, 5, 6, 7];
    const started: number[] = [], ends = far.map((_, i) => takeTurn(() => far[i], () => started.push(i)));
    vi.advanceTimersByTime(30);
    far = [...far].reverse(); ends[0]();
    expect(started.at(-1)).toBe(7);
    ends.forEach(stop => stop());
  });
  it('does not let slow files hold the others', () => {
    const started: number[] = [], ends = [0, 1, 2, 3, 4, 5, 6].map(i => takeTurn(() => i, () => started.push(i)));
    vi.advanceTimersByTime(2900);
    expect(started).toHaveLength(5);
    vi.advanceTimersByTime(200);
    expect(started).toHaveLength(7);
    ends.forEach(stop => stop());
  });
});

describe('asks for a file until it arrives', () => {
  const there = { type: 'opaqueredirect', status: 0, ok: false }, busy = { type: 'cors', status: 503, ok: false }, gone = { type: 'cors', status: 404, ok: false };
  /** The server gives these answers, one after the other, and then keeps the last one. The browser opens the file when `opens` says so. */
  const setup = (answers: object[], opens: (time: number) => boolean) => {
    const seen: FileState[] = [], ask = vi.fn(async () => answers.length > 1 ? answers.shift() : answers[0]);
    vi.stubGlobal('fetch', ask);
    let times = 0;
    const file = openFile('https://example.com/a.jpg', () => 0, state => {
      seen.push(state);
      if (state === 'asked') { const time = ++times; setTimeout(() => opens(time) ? file.loaded() : file.failed(), 100); }
    });
    file.ask();
    return { file, seen, ask, times: () => times };
  };
  const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60000);

  it('needs nothing else when it opens the first time', async () => {
    const { seen, ask } = setup([there], () => true);
    await minutes(1);
    expect(seen).toEqual(['waiting', 'asked', 'ready']); expect(ask).not.toHaveBeenCalled();
  });
  it('asks again by itself when it is refused', async () => {
    const { seen, ask, times } = setup([busy, busy, there], time => time > 1);
    await vi.advanceTimersByTimeAsync(200);
    expect(seen.at(-1)).toBe('waiting');
    await vi.advanceTimersByTimeAsync(7000);
    expect(seen.at(-1)).toBe('ready'); expect(ask).toHaveBeenCalledTimes(3); expect(times()).toBe(2);
  });
  it('stops when the file was deleted', async () => {
    const { seen, ask } = setup([gone], () => false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(seen.at(-1)).toBe('gone');
    await minutes(5);
    expect(ask).toHaveBeenCalledOnce();
  });
  it('stops when the file is there but does not open', async () => {
    const { seen, times } = setup([there], () => false);
    await vi.advanceTimersByTimeAsync(4000);
    expect(seen.at(-1)).toBe('broken'); expect(times()).toBe(3);
  });
  it('gives up after a while, and begins again when it is asked to', async () => {
    const { file, seen, ask } = setup([busy], () => false);
    await minutes(3);
    expect(seen.at(-1)).toBe('refused'); expect(ask).toHaveBeenCalledTimes(7);
    ask.mockImplementation(async () => there); file.ask();
    await vi.advanceTimersByTimeAsync(50);
    expect(seen.at(-1)).toBe('asked');
    file.close();
  });
  it('also tries when the server does not say anything about the file, as with links to other sites', async () => {
    for (const silence of [() => Promise.reject(new TypeError('Failed to fetch')), async () => ({ type: 'cors', status: 403, ok: false })]) {
      const { seen, times } = setup([there], time => time === 3);
      vi.stubGlobal('fetch', vi.fn(silence));
      await vi.advanceTimersByTimeAsync(5000);
      expect(seen.at(-1)).toBe('ready'); expect(times()).toBe(3);
    }
  });
  it('has nothing to ask for without an address', async () => {
    const seen: FileState[] = [];
    openFile('', () => 0, state => seen.push(state)).ask(); await minutes(1);
    expect(seen).toEqual(['gone']);
  });
  it('does nothing else after it is closed', async () => {
    const { file, seen, ask } = setup([busy], () => false);
    await vi.advanceTimersByTimeAsync(200);
    file.close(); const count = seen.length;
    await minutes(3);
    expect(seen).toHaveLength(count); expect(ask).not.toHaveBeenCalled();
  });
});
