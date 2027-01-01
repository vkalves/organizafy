import coreUrl from '@ffmpeg/core?url';
import wasmUrl from '@ffmpeg/core/wasm?gzipped';

/**
 * Converts a video here, in the browser, to one that every browser opens. It takes about twice the length of the
 * video. `onProgress` gets from 0 to 100.
 */
export function convertVideo(video: Blob, name: string, onProgress: (percent: number) => void, signal?: AbortSignal) {
  return new Promise<File>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const worker = new Worker(new URL('./convert-video.worker.ts', import.meta.url), { type: 'module' });
    const end = (then: () => void) => { worker.terminate(); signal?.removeEventListener('abort', cancel); then(); };
    const cancel = () => end(() => reject(signal!.reason));
    const fail = (message: string) => end(() => reject(new Error(message)));
    signal?.addEventListener('abort', cancel);
    worker.onerror = () => fail('O conversor de vídeo não abriu. Recarregue a página (F5) e tente de novo.');
    worker.onmessage = ({ data }: MessageEvent<{ progress?: number; done?: Uint8Array; error?: 'missing' | 'no picture' | 'unreadable' }>) => {
      if (data.done) end(() => resolve(new File([data.done!], `${name.replace(/\.\w+$/, '')}.mp4`, { type: 'video/mp4' })));
      else if (data.error === 'no picture') fail('Este arquivo só tem som, não tem imagem.');
      else if (data.error === 'missing') fail('Não foi possível baixar o conversor de vídeo. Confira sua conexão, recarregue a página (F5) e tente de novo.');
      else if (data.error) fail('O arquivo está com defeito ou em um formato desconhecido.');
      else if (Number.isFinite(data.progress)) onProgress(Math.round(Math.min(.99, Math.max(0, data.progress!)) * 100));
    };
    // The worker may live at another address, so these go whole.
    worker.postMessage({ video, coreUrl: new URL(coreUrl, location.href).href, wasmUrl: new URL(wasmUrl, location.href).href });
  });
}
