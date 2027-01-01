import { useRef, type CSSProperties, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { useFile } from './loading';

/** What happened to a file, and a way to ask for it again. */
export function FileMessage({ children, className = '', action = 'Tentar novamente', onRetry }: { children: ReactNode; className?: string; action?: string; onRetry?: () => void }) {
  return <div className={`slide-video-message ${className}`} role="status">
    <p>{children}</p>
    {onRetry && <button type="button" className="nodrag nopan" onClick={onRetry}><RefreshCw aria-hidden="true" />{action}</button>}
  </div>;
}

type Props = { src?: string; alt: string; quiet?: boolean; lazy?: boolean; style?: CSSProperties; onSize?: (width: number, height: number) => void };
/** An image is only seen when it is whole. Until then there is nothing in its place if `quiet`, or else what is going on. */
export function SlideImage({ src, alt, quiet, lazy, style, onSize }: Props) {
  const image = useRef<HTMLImageElement>(null), file = useFile(src, image, { lazy }), { state } = file;
  return <>
    <img ref={image} draggable={false} src={file.src} alt={alt} style={{ ...style, visibility: state === 'ready' ? undefined : 'hidden' }}
      onLoad={e => { file.loaded(); onSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight); }} onError={file.failed} />
    {!quiet && (state === 'waiting' || state === 'asked') && <div className="slide-late">Carregando imagem…</div>}
    {!quiet && (state === 'gone' || state === 'broken' || state === 'refused') && <FileMessage className="is-image" onRetry={file.ask}>
      {state === 'gone' ? 'Este arquivo não existe mais. Adicione a imagem de novo.' : state === 'broken' ? 'O navegador não conseguiu abrir esta imagem. Adicione outro arquivo.' : 'Não foi possível baixar a imagem. Confira sua conexão e tente novamente.'}
    </FileMessage>}
  </>;
}
