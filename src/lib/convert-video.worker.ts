/// <reference lib="webworker" />
// Runs the converter apart from the page, which goes on working. Each worker has one, and does one job at a time.
import type { Job, Result } from './convert-video';

const said: string[] = [];
let core: any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function start(module: WebAssembly.Module, coreUrl: string) {
  const { default: create } = await import(/* @vite-ignore */ coreUrl);
  core = await create({
    // Already compiled, once for all the workers.
    instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => { void WebAssembly.instantiate(module, imports).then(instance => done(instance, module)); return {}; },
  });
  core.setLogger(({ message }: { message: string }) => {
    const frame = /^frame=\s*(\d+)/.exec(message);
    if (frame) self.postMessage({ frame: +frame[1] } satisfies Result);
    said.push(message);
  });
  core.setProgress(({ progress }: { progress: number }) => self.postMessage({ progress } satisfies Result));
  core.FS.mkdir('/in');
}

self.onmessage = async ({ data: { module, coreUrl, video, parts, tool, args } }: MessageEvent<Job>) => {
  try {
    if (!core) await start(module, coreUrl);
    said.length = 0;
    core.FS.mount(core.FS.filesystems.WORKERFS, { blobs: [{ name: 'video', data: video }] }, '/in');
    if (parts) core.FS.writeFile('/parts', new Uint8Array(await parts.arrayBuffer()), { canOwn: true });
    core.reset(); core[tool](...args);
    const made = tool === 'exec' && core.ret === 0;
    const file = made ? new Blob([core.FS.readFile('/out')]) : undefined;
    for (const path of ['/out', '/parts']) if (core.FS.analyzePath(path).exists) core.FS.unlink(path);
    core.FS.unmount('/in');
    self.postMessage({ done: { ok: tool === 'ffprobe' || made, file, said: said.slice() } } satisfies Result);
  } catch (error) {
    self.postMessage({ done: { ok: false, said: [...said, String(error)] } } satisfies Result);
  }
};
