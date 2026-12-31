import { useEffect, useState, type ComponentType } from "react";
import { AppLoading } from "@/components/common/AppLoading";
import { writesSettled } from "@/lib/pending-writes";

const KEY = "organizafy:loaded-again";
const LIMIT = 20;
const PAUSE = 3000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** How long to wait before loading the app again: nothing the first time, and null after many times in a row. */
function nextWait(): number | null {
  try {
    const [times, at] = JSON.parse(sessionStorage.getItem(KEY) ?? "[0,0]");
    const inARow = Date.now() - at < 120_000 ? times : 0;
    if (inARow >= LIMIT) return null;
    sessionStorage.setItem(KEY, JSON.stringify([inARow + 1, Date.now()]));
    return inARow && PAUSE;
  } catch {
    // Without keeping count it could go on forever.
    return null;
  }
}

/** Without a connection, what is on screen is better than the error page of the browser. */
const siteAnswers = () =>
  fetch("/", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout?.(10_000) })
    .then(answer => answer.ok, () => false);

export type LoadPage = () => Promise<{ default: ComponentType }>;

/**
 * Takes the place of a page whose file is not there. Each release replaces the files of the previous one: whoever had
 * the app open does not find the other pages any more, and for about a minute not every server has the new ones.
 * Loading the app again solves both. It does that by itself, and only shows the error if it keeps happening.
 */
export function LoadAgain({ load, error }: { load: LoadPage; error: Error }) {
  const [Page, setPage] = useState<ComponentType | null>(null);
  const [offline, setOffline] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let left = false;
    // It may be missing only on that server, or for a moment. Vite asks for the styles of a page just once, though.
    const askAgain = () => /preload css/i.test(error.message) ? null : load().catch(() => null);
    const recover = async () => {
      let page = await askAgain();
      while (!page && !left) {
        const wait = nextWait();
        if (wait === null) return setGaveUp(true);
        // The page that was just left may still be saving.
        await Promise.all([sleep(wait), writesSettled()]);
        page = left ? null : await askAgain();
        if (page || left) break;
        const answers = await siteAnswers();
        if (left) return;
        if (answers) return location.reload();
        setOffline(true);
      }
      if (page && !left) setPage(() => page.default);
    };
    void recover();
    return () => { left = true; };
  }, [load, error]);

  if (gaveUp) throw error;
  if (Page) return <Page />;
  return <AppLoading label={offline ? "Sem conexão. Tentando de novo..." : undefined} />;
}
