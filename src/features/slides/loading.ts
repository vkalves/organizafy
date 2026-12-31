import { useEffect, useMemo, useState, type RefObject } from 'react';

/**
 * The server that keeps the files answers about ten requests at the same moment and refuses the others. So the
 * files take turns, beginning with what is in front of the person, and there is always room left for saving.
 */
const AT_ONCE = 5;
/** A file that is slow to arrive does not hold the others for longer than this. */
const LONGEST_TURN = 3000;
const line = new Set<{ rank: () => number; start: () => void }>();
let busy = 0;
function advance() {
  while (busy < AT_ONCE && line.size) {
    const [next] = [...line].map(turn => ({ turn, rank: turn.rank() })).sort((a, b) => a.rank - b.rank);
    line.delete(next.turn); busy++; next.turn.start();
  }
}
/** Calls `start` when the turn comes. The result ends the turn, or leaves the line. */
export function takeTurn(rank: () => number, start: () => void) {
  let started = false, timer = 0;
  const end = () => {
    clearTimeout(timer); line.delete(turn);
    if (started) { started = false; busy--; advance(); }
  };
  const turn = { rank, start: () => { started = true; timer = window.setTimeout(end, LONGEST_TURN); start(); } };
  line.add(turn);
  // Not before the others that appeared together are in line too, and the camera is where it opens.
  setTimeout(advance, 30);
  return end;
}

/** `broken` arrived and does not open, `gone` was deleted, `refused` did not come after many tries. */
export type FileState = 'waiting' | 'asked' | 'ready' | 'broken' | 'gone' | 'refused';
/** Before asking again, a little longer each time. */
const WAITS = [500, 1000, 2000, 4000, 8000, 15000, 30000];

/** The browser does not say why an image or a video did not open. The server does: it only shows the way to what it has. */
async function look(src: string) {
  try {
    const answer = await fetch(src, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout?.(10000) });
    void answer.body?.cancel();
    if (answer.ok || answer.type === 'opaqueredirect') return 'there';
    return answer.status === 404 ? 'gone' : answer.status === 429 || answer.status >= 500 ? 'busy' : 'unknown';
  } catch { return 'unknown'; }
}

/** Asks for a file until it arrives. */
export function openFile(src: string, rank: () => number, show: (state: FileState) => void) {
  let tries = 0, found = 0, step = 0, timer = 0, end = () => {};
  const close = () => { step++; clearTimeout(timer); end(); };
  const turnTo = (state: FileState) => { close(); show(state); };
  const next = () => {
    if (!src) return turnTo('gone');
    turnTo('waiting');
    const mine = step;
    end = takeTurn(rank, async () => {
      if (tries) {
        const answer = await look(src);
        if (mine !== step) return;
        if (answer === 'gone') return turnTo('gone');
        if (answer === 'busy') return failed();
        if (answer === 'there') found++;
      }
      show('asked');
    });
  };
  const failed = () => {
    // The server had it both times, so it is the file that does not open.
    if (found > 1) return turnTo('broken');
    if (tries === WAITS.length) return turnTo('refused');
    turnTo('waiting');
    timer = window.setTimeout(next, WAITS[tries++] * (.75 + Math.random() / 2));
  };
  const reset = (then: () => void) => () => { tries = found = 0; then(); };
  return {
    close, failed,
    ask: reset(next),
    loaded: reset(() => turnTo('ready')),
    broken: reset(() => turnTo('broken')),
    /** It is being loaded again without waiting for a turn. */
    reloading: () => show('asked'),
  };
}

const distance = (element?: Element | null) => {
  if (!element) return Infinity;
  const { x, y, width, height } = element.getBoundingClientRect();
  return Math.hypot(x + width / 2 - innerWidth / 2, y + height / 2 - innerHeight / 2);
};

/**
 * An image or a video that waits for its turn, and asks again by itself when it is refused. `later` puts it behind
 * what is up to a screen away from it, and `lazy` leaves it out of the line until it is about to be seen.
 */
export function useFile(src: string | undefined, element: RefObject<Element>, { later = false, lazy = false } = {}) {
  const [state, setState] = useState<FileState>('waiting');
  const file = useMemo(() => openFile(src ?? '', () => distance(element.current?.parentElement) + (later ? innerWidth : 0), setState), [src, element, later]);
  useEffect(() => {
    const box = element.current?.parentElement;
    if (!lazy || !box || !window.IntersectionObserver) { file.ask(); return file.close; }
    const near = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { near.disconnect(); file.ask(); } }, { rootMargin: '300px' });
    near.observe(box);
    return () => { near.disconnect(); file.close(); };
  }, [file, element, lazy]);
  useEffect(() => {
    if (state !== 'refused') return;
    window.addEventListener('online', file.ask);
    return () => window.removeEventListener('online', file.ask);
  }, [state, file]);
  return { ...file, state, src: state === 'asked' || state === 'ready' || state === 'broken' ? src : undefined };
}
