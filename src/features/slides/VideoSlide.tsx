import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useFile } from './loading';
import { FileMessage } from './SlideImage';

type Props = { src?: string; name?: string; presenting: boolean; muted?: boolean; onConvert?: () => Promise<void>; onDimensions?: (width: number, height: number) => void };
function videoErrorMessage(code?: number) {
  if (code === 2) return 'Não foi possível baixar o vídeo. Confira sua conexão e tente novamente.';
  if (code === 3 || code === 4) return 'Este navegador não abre este vídeo. Ele pode ser MP4 e mesmo assim ter sido gravado em outro formato, como o H.265.';
  return 'Não foi possível carregar o vídeo. Tente novamente ou adicione outro arquivo.';
}

/**
 * The browser opens only six connections to the place where the files are, and a video that is downloaded to the end
 * keeps one of them. So only some are. Of the others comes the beginning, which is enough to start at once.
 */
const WHOLE = 4;
let whole = 0;

export function VideoSlide({ src, name, presenting, muted, onConvert, onDimensions }: Props) {
  const player = useRef<HTMLVideoElement>(null);
  const file = useFile(src, player, { later: true }), { state } = file;
  const opening = state === 'waiting' || state === 'asked';
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(true);
  const [converting, setConverting] = useState(false);
  const [preload, setPreload] = useState<'auto' | 'metadata'>('metadata');
  useEffect(() => {
    if (whole >= WHOLE) return;
    whole++; setPreload('auto');
    return () => { whole--; };
  }, []);
  useEffect(() => {
    setSlow(false);
    if (state !== 'waiting' && state !== 'asked') return;
    const timer = window.setTimeout(() => setSlow(true), 20000);
    return () => clearTimeout(timer);
  }, [state]);
  // With all the videos on mute this one stays so, whatever its own controls say. After that it is as it was before.
  useEffect(() => {
    const video = player.current;
    if (!video || !muted) return;
    const before = video.muted, keep = () => { video.muted = true; };
    keep(); video.addEventListener('volumechange', keep);
    return () => { video.removeEventListener('volumechange', keep); if (video.isConnected) video.muted = before; };
  }, [muted]);
  /** Playing, or asked to: a failure does not count as a pause. */
  const wanted = useRef(false);
  /** New addresses asked for without the video working again. */
  const tries = useRef(0);
  /** Where it was when it failed. */
  const place = useRef(0);
  /**
   * The address of the file expires some minutes after the video opens, and the browser needs it again to
   * go back to the beginning of a long video. Loading again gets a new address and goes on from the same place.
   */
  const renew = (video: HTMLVideoElement) => {
    const time = video.currentTime;
    tries.current++; file.reloading();
    video.load(); video.currentTime = time;
    if (wanted.current) void video.play().catch(() => undefined);
  };
  const convert = onConvert && (() => { setConverting(true); void onConvert().finally(() => setConverting(false)); });
  const retry = () => { tries.current = 0; file.ask(); };
  const toggle = () => {
    const video = player.current;
    if (!video) return;
    // It is not here: it plays as soon as it arrives.
    if (!file.src || video.error) { wanted.current = true; retry(); }
    else if (video.paused) void video.play().catch(() => undefined); else video.pause();
  };
  /** When the sign was clicked. If that was the first half of a double click, the other half does not pause the video. */
  const signed = useRef(-Infinity);
  return <div className="slide-video">
    <div className="slide-video-frame">
      <video ref={player} className={presenting ? undefined : 'nodrag nopan nowheel'} src={file.src} controls={!presenting} playsInline preload={preload} aria-label={name || 'Vídeo do slide'}
        onClick={() => { if (presenting) toggle(); }}
        onPlay={() => { wanted.current = true; setPaused(false); }}
        onPause={e => { if (!e.currentTarget.error) wanted.current = false; setPaused(true); }}
        onLoadedMetadata={e => {
          const video = e.currentTarget;
          onDimensions?.(video.videoWidth, video.videoHeight);
          if (place.current > video.currentTime) video.currentTime = place.current;
          place.current = 0;
          // Not every browser goes on to the first picture by itself.
          if (preload === 'metadata' && video.videoWidth) file.loaded();
        }}
        onLoadedData={e => {
          const video = e.currentTarget;
          onDimensions?.(video.videoWidth, video.videoHeight);
          if (!video.videoWidth) { setError('Este navegador não mostra a imagem deste vídeo. Ele pode ser MP4 e mesmo assim ter sido gravado em outro formato, como o H.265.'); return file.broken(); }
          file.loaded();
          if (wanted.current && video.paused) void video.play().catch(() => undefined);
          setPaused(video.paused);
        }}
        onPlaying={() => { tries.current = 0; if (player.current?.videoWidth) file.loaded(); }}
        onSeeked={() => { tries.current = 0; }}
        onError={e => {
          const video = e.currentTarget, code = video.error?.code;
          if (code === 2 && video.readyState > 0 && tries.current < 2) return renew(video);
          place.current = video.currentTime;
          setError(videoErrorMessage(code));
          // What arrived and cannot be read will not get better.
          if (code === 3) file.broken(); else file.failed();
        }} />
      {/* The player keeps the mouse for itself, so this layer lets the video be dragged. Only its controls, at the bottom, stay out. */}
      {!presenting && <div className="slide-video-drag" data-testid="video-drag-area" onDoubleClick={e => { if (e.timeStamp - signed.current > 600) toggle(); }} />}
      {/* Without it, a video that is not playing looks like a picture. While presenting, all of the video answers the click. */}
      {paused && state === 'ready' && <div className="slide-video-paused" data-testid="video-paused">
        <span className={presenting ? undefined : 'is-button'} onClick={e => { if (e.detail > 1 || e.shiftKey || e.ctrlKey || e.metaKey) return; signed.current = e.timeStamp; toggle(); }}><Play /></span>
      </div>}
      {!presenting && opening && !slow && <div role="status" className="slide-video-loading">Carregando vídeo…</div>}
      {/* What the browser cannot open will not open by asking again. */}
      {!presenting && state === 'broken' && convert ? <FileMessage action="Converter vídeo" onRetry={converting ? undefined : convert}>
        {converting ? 'Convertendo o vídeo. Ele aparece aqui quando ficar pronto.' : error}
      </FileMessage> : !presenting && (slow || !opening && state !== 'ready') && <FileMessage onRetry={retry}>
        {slow ? 'O vídeo está demorando para abrir. Tente reproduzir ou carregar novamente.' : state === 'gone' ? 'Este arquivo não existe mais. Adicione o vídeo de novo.' : state === 'refused' ? videoErrorMessage(2) : error}
      </FileMessage>}
    </div>
  </div>;
}
