import coreUrl from '@ffmpeg/core?url';
import wasmUrl from '@ffmpeg/core/wasm?gzipped';

/** `args` are for the command line of ffmpeg or ffprobe. The video is at /in/video, `parts` at /parts, and the result is expected at /out. */
export type Job = { module: WebAssembly.Module; coreUrl: string; video: Blob; parts?: Blob; tool: 'exec' | 'ffprobe'; args: string[] };
type Done = { ok: boolean; file?: Blob; said: string[] };
export type Result = { frame?: number; progress?: number; done?: Done };

// --- The workers, shared by all the videos that are being converted

const { hardwareConcurrency: cores = 4, deviceMemory: memory = 8 } = navigator as Navigator & { deviceMemory?: number };
export const WORKERS = Math.max(2, Math.min(cores, memory > 4 ? 8 : 4));
type Task = Omit<Job, 'module' | 'coreUrl'> & { weight: number; signal?: AbortSignal; onStep?: (step: Result) => void; resolve: (done: Done) => void; reject: (error: unknown) => void };
const waiting: Task[] = [], idle: Worker[] = [];
let busy = 0, rest: ReturnType<typeof setTimeout> | undefined;

/** Downloaded the first time that a video needs it. */
let converter: Promise<WebAssembly.Module> | undefined;
const loadConverter = () => converter ??= (async () => {
  const answer = await fetch(wasmUrl);
  if (!answer.ok) throw new Error();
  const bytes = new Uint8Array(await answer.arrayBuffer());
  // It comes compressed, unless the browser has already taken care of it.
  const packed = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return WebAssembly.compile(packed ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : bytes);
})().catch(() => { converter = undefined; throw new Error('Não foi possível baixar o conversor de vídeo. Confira sua conexão, recarregue a página (F5) e tente de novo.'); });

function next(module: WebAssembly.Module) {
  clearTimeout(rest);
  // What they used of the memory only comes back when they end.
  if (!waiting.length && !busy) rest = setTimeout(() => { for (const worker of idle.splice(0)) worker.terminate(); }, 5000);
  while (waiting.length && (!busy || busy + waiting[0].weight <= WORKERS)) {
    const { weight, signal, onStep, resolve, reject, ...job } = waiting.shift()!;
    const worker = idle.pop() ?? new Worker(new URL('./convert-video.worker.ts', import.meta.url), { type: 'module' });
    busy += weight;
    const end = (reuse: boolean, then: () => void) => {
      signal?.removeEventListener('abort', stop); worker.onmessage = worker.onerror = null;
      busy -= weight; if (reuse) idle.push(worker); else worker.terminate();
      then(); next(module);
    };
    const stop = () => end(false, () => reject(signal!.reason));
    signal?.addEventListener('abort', stop);
    worker.onerror = () => end(false, () => reject(new Error('O conversor de vídeo não abriu. Recarregue a página (F5) e tente de novo.')));
    worker.onmessage = ({ data }: MessageEvent<Result>) => { if (data.done) { const { done } = data; end(done.ok, () => resolve(done)); } else onStep?.(data); };
    // The worker may live at another address, so this goes whole.
    worker.postMessage({ ...job, module, coreUrl: new URL(coreUrl, location.href).href } satisfies Job);
  }
}
async function run(task: Omit<Task, 'resolve' | 'reject'>, first = false) {
  const module = await loadConverter();
  task.signal?.throwIfAborted();
  return new Promise<Done>((resolve, reject) => {
    const entry: Task = { ...task, resolve, reject };
    task.signal?.addEventListener('abort', () => { const at = waiting.indexOf(entry); if (at >= 0) { waiting.splice(at, 1); reject(task.signal!.reason); } }, { once: true });
    waiting[first ? 'unshift' : 'push'](entry); next(module);
  });
}

// --- One video

type Look = { picture: boolean; sound?: string; size: number; seconds: number; frames: number[]; keys: number[] };
/** What ffprobe told about a video: when each frame shows, in order, and which ones can be read without those before. */
export function readLook(said: string[]): Look {
  const text = said.join('\n'), [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(text) ?? [], [, width, height] = /Video: .*?\b(\d{2,5})x(\d{2,5})\b/.exec(text) ?? [];
  const packets = [...text.matchAll(/^(-?[\d.]+|N\/A),([K_])[^\n]*$/gm)], whole = packets.every(([, time]) => time !== 'N/A');
  const times = (only: boolean) => whole ? packets.filter(([, , key]) => !only || key === 'K').map(([, time]) => +time).sort((a, b) => a - b) : [];
  return { picture: /: Video: /.test(text), sound: /: Audio: (\w+)/.exec(text)?.[1], size: width ? +width * +height : 0, seconds: h ? +h * 3600 + +m * 60 + +s : 0, frames: times(false), keys: times(true) };
}
type Part = { from?: number; to?: number; seek: number; frames: number };
/** Parts of a video that can be converted at the same time, for that many workers. */
export function splitVideo({ frames, keys }: Pick<Look, 'frames' | 'keys'>, workers: number): Part[] {
  const count = frames.length, at = (time: number) => frames.findIndex(f => f >= time), starts = keys.map(at);
  if (!count || keys[0] !== frames[0] || workers < 2 || count < 60) return [];
  // Where nothing has to be read twice, and more parts than workers, so that they all end together.
  let cuts = [0];
  for (const start of starts) if (start - cuts.at(-1)! >= Math.max(30, count / workers / 2.5)) cuts.push(start);
  if (cuts.length < workers) {
    // Too few of those. A part that starts in the middle has to read from the last one on, which costs about a third of converting, so it is shorter.
    const before = (i: number) => i - starts.filter(start => start <= i).at(-1)!, most = Math.min(workers, Math.floor(count / 30));
    const cut = (cost: number) => { const found = [0]; for (let i = 0; i < count && found.length <= most;) { i += Math.max(1, Math.round(cost - before(i) / 3)); found.push(i); } return found; };
    let low = count / most, high = count * 2;
    while (high - low > 1) { const cost = (low + high) / 2; if (cut(cost).at(-1)! >= count) high = cost; else low = cost; }
    cuts = cut(high).filter(i => i < count);
  }
  return cuts.map((start, i) => ({ from: i ? frames[start] : undefined, to: cuts[i + 1] === undefined ? undefined : frames[cuts[i + 1]], seek: keys[starts.filter(s => s <= start).length - 1], frames: (cuts[i + 1] ?? count) - start }));
}

/** The storage takes up to 100 MB. This leaves room for the sound. */
const MAX_KILOBITS = 85 * 8 * 1000;
/** Up to 1920 on the longest side, and never odd, which H.264 does not take. */
const side = (length: string) => `trunc(${length}*min(1,1920/max(iw,ih))/2)*2`, SCALE = `scale=w='${side('iw')}':h='${side('ih')}'`;
const picture = (seconds: number) => {
  // A long video gets less per second, so that it still fits.
  const rate = Math.min(8000, seconds ? Math.floor(MAX_KILOBITS / seconds) : 8000);
  return ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`, '-pix_fmt', 'yuv420p', '-stats_period', '0.25'];
};
const SOUND = ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'], MP4 = ['-movflags', '+faststart', '-f', 'mp4', '/out'];

/** How many videos are being converted. */
let videos = 0;
/**
 * Converts a video here, in the browser, to one that every browser opens: MP4 with H.264 and AAC. Several can go at
 * the same time, and each is done in parts. `onProgress` gets from 0 to 100.
 */
export async function convertVideo(video: Blob, name: string, onProgress: (percent: number) => void, signal?: AbortSignal) {
  videos++;
  let best = 0;
  const tell = (share: number) => { const percent = Math.round(Math.min(.99, share) * 100); if (percent > best) onProgress(best = percent); };
  try {
    const look = readLook((await run({ video, tool: 'ffprobe', args: ['-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', '/in/video'], weight: 1, signal }, true)).said);
    if (!look.picture) throw new Error(look.sound ? 'Este arquivo só tem som, não tem imagem.' : 'O arquivo está com defeito ou em um formato desconhecido.');
    // A 4K video takes several times the memory.
    const common = { video, tool: 'exec' as const, weight: look.size > 2600000 ? 2 : 1, signal }, count = look.frames.length;
    const inParts = async () => {
      // With a lot of videos there is always something for each worker to do, and nothing has to be read twice.
      const parts = splitVideo(look, Math.max(1, Math.ceil(WORKERS / common.weight / Math.ceil(videos / 3))));
      if (parts.length < 2) return;
      const frames = parts.map(() => 0), stop = new AbortController(), halt = () => stop.abort(signal!.reason);
      signal?.addEventListener('abort', halt);
      try {
        const done = await Promise.all(parts.map(async ({ from, to, seek }, i) => {
          const trim = [from !== undefined && `start=${from}`, to !== undefined && `end=${to}`].filter(Boolean).join(':');
          const part = await run({ ...common, signal: stop.signal, args: ['-noaccurate_seek', '-seek_timestamp', '1', '-ss', `${seek}`, '-copyts', '-i', '/in/video', '-map', '0:v:0', '-vf', `trim=${trim},${SCALE}`, '-fps_mode', 'passthrough', ...picture(look.seconds), '-muxdelay', '0', '-muxpreload', '0', '-f', 'mpegts', '/out'],
            onStep: ({ frame = 0 }) => { frames[i] = frame; tell(frames.reduce((a, b) => a + b) / count * .97); } });
          if (!part.ok) throw new Error(part.said.slice(-3).join(' '));
          return part.file!;
        }));
        let joined = 0;
        const { ok, file } = await run({ ...common, weight: 1, parts: new Blob(done), args: ['-copyts', '-i', '/parts', '-copyts', '-i', '/in/video', '-map', '0:v:0', '-map', '1:a:0?', '-c:v', 'copy', ...(look.sound === 'aac' ? ['-c:a', 'copy'] : SOUND), ...MP4], onStep: ({ frame }) => { joined = frame ?? joined; } }, true);
        if (ok && Math.abs(joined - count) <= Math.max(2, count / 100)) return file;
      } catch (error) {
        // Any other trouble is for the simple way to deal with.
        if (signal?.aborted) throw error;
        stop.abort(error);
      } finally { signal?.removeEventListener('abort', halt); }
    };
    const whole = async () => {
      const { ok, file } = await run({ ...common, args: ['-i', '/in/video', '-map', '0:v:0', '-map', '0:a:0?', '-vf', SCALE, ...picture(look.seconds), ...SOUND, ...MP4],
        onStep: ({ frame, progress }) => { if (count && frame) tell(frame / count); else if (!count && Number.isFinite(progress)) tell(progress!); } });
      if (!ok) throw new Error('O arquivo está com defeito ou em um formato desconhecido.');
      return file!;
    };
    return new File([await inParts() ?? await whole()], `${name.replace(/\.\w+$/, '')}.mp4`, { type: 'video/mp4' });
  } finally { videos--; }
}
