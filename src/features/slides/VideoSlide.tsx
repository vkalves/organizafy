import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

type Props = { src?: string; name?: string; presenting: boolean; onDimensions?: (width: number, height: number) => void };
function videoErrorMessage(code?: number) {
  if (code === 2) return 'Não foi possível baixar o vídeo. Confira sua conexão e tente novamente.';
  if (code === 3 || code === 4) return 'O navegador não conseguiu reproduzir este arquivo. Use MP4 com vídeo H.264 e áudio AAC.';
  return 'Não foi possível carregar o vídeo. Tente novamente ou adicione outro arquivo.';
}

export function VideoSlide({ src, name, presenting, onDimensions }: Props) {
  const player = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'slow'>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState('loading'); setError('');
    const timer = window.setTimeout(() => setState(current => current === 'loading' ? 'slow' : current), 20000);
    return () => clearTimeout(timer);
  }, [src, attempt]);
  const toggle = () => { const video = player.current; if (!video) return; if (video.paused) void video.play().catch(() => undefined); else video.pause(); };
  const retry = () => { setAttempt(a => a + 1); player.current?.load(); };
  return <div className="slide-video">
    <div className="slide-video-frame">
      <video ref={player} className={presenting ? undefined : 'nodrag nopan nowheel'} src={src} controls={!presenting} playsInline preload="auto" aria-label={name || 'Vídeo do slide'}
        onClick={() => { if (presenting) toggle(); }}
        onLoadedMetadata={e => onDimensions?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
        onLoadedData={e => {
          onDimensions?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight);
          if (e.currentTarget.videoWidth > 0) setState('ready');
          else { setError('Este arquivo não contém uma imagem de vídeo que o navegador consiga reproduzir. Use MP4 com vídeo H.264 e áudio AAC.'); setState('error'); }
        }}
        onPlaying={() => { if (player.current?.videoWidth) setState('ready'); }}
        onError={e => { setError(videoErrorMessage(e.currentTarget.error?.code)); setState('error'); }} />
      {/* The player keeps the mouse for itself, so this layer lets the video be dragged. Only its controls, at the bottom, stay out. */}
      {!presenting && <div className="slide-video-drag" data-testid="video-drag-area" onDoubleClick={toggle} />}
      {!presenting && state === 'loading' && <div role="status" className="slide-video-loading">Carregando vídeo…</div>}
      {!presenting && (state === 'error' || state === 'slow') && <div className="slide-video-message" role="status">
        <p>{state === 'slow' ? 'O vídeo está demorando para abrir. Tente reproduzir ou carregar novamente.' : error}</p>
        <button type="button" className="nodrag nopan" onClick={retry}><RefreshCw aria-hidden="true" />Tentar novamente</button>
      </div>}
    </div>
  </div>;
}
