/// <reference lib="webworker" />
// Turns any video into one that every browser opens: MP4 with H.264 and AAC. It runs apart, so that the page does not stop.

async function read(url: string) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error();
  const bytes = new Uint8Array(await answer.arrayBuffer());
  // It comes compressed, unless the browser has already taken care of it.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
/** The storage takes up to 100 MB. This leaves room for the sound. */
const MAX_KILOBITS = 85 * 8 * 1000;
/** Up to 1920 on the longest side, and never odd, which H.264 does not take. */
const side = (length: string) => `trunc(${length}*min(1,1920/max(iw,ih))/2)*2`;

self.onmessage = async ({ data: { video, coreUrl, wasmUrl } }: MessageEvent<{ video: Blob; coreUrl: string; wasmUrl: string }>) => {
  const said: string[] = [];
  try {
    const [{ default: create }, wasmBinary] = await Promise.all([import(/* @vite-ignore */ coreUrl), read(wasmUrl)]).catch(() => { throw new Error('missing'); });
    const core = await create({ wasmBinary });
    core.setLogger(({ message }: { message: string }) => { said.push(message); });
    core.setProgress(({ progress }: { progress: number }) => self.postMessage({ progress }));
    core.FS.mkdir('/in');
    core.FS.mount(core.FS.filesystems.WORKERFS, { blobs: [{ name: 'video', data: video }] }, '/in');
    // It only tells what the video is. A long one gets less per second, so that it still fits in the storage.
    core.exec('-i', '/in/video'); core.reset();
    const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(said.join('\n')) ?? [], seconds = h ? +h * 3600 + +m * 60 + +s : 0;
    const rate = Math.min(10000, seconds ? Math.floor(MAX_KILOBITS / seconds) : 10000);
    core.exec('-i', '/in/video', '-map', '0:v:0', '-map', '0:a:0?', '-vf', `scale=w='${side('iw')}':h='${side('ih')}'`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`, '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart', '/out.mp4');
    if (core.ret !== 0) throw new Error(said.some(line => /matches no streams/.test(line)) ? 'no picture' : 'unreadable');
    const done: Uint8Array = core.FS.readFile('/out.mp4');
    self.postMessage({ done }, [done.buffer]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error && ['missing', 'no picture'].includes(error.message) ? error.message : 'unreadable' });
  }
};
