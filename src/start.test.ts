import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";

const page = new DOMParser().parseFromString(html, "text/html"), script = page.head.querySelector("script")!.textContent!;
const origin = "https://organizafy.example";
let failed: (event: { target: unknown }) => void;
const reload = vi.fn();
/** The page as it is before the app takes its place, with the script of index.html. */
function start() {
  document.body.innerHTML = page.body.innerHTML;
  new Function("addEventListener", "location", script)((_: string, listener: typeof failed) => { failed = listener; }, { origin, reload });
}
const file = (tag: string, props: object) => Object.assign(document.createElement(tag), props);
const entry = () => file("script", { src: `${origin}/assets/index-a1b2.js` });

beforeEach(() => { vi.useFakeTimers(); sessionStorage.clear(); reload.mockReset(); start(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

describe("the start of the app", () => {
  it("is tried again by itself when one of its files is not there", () => {
    failed({ target: entry() }); failed({ target: file("link", { rel: "stylesheet", href: `${origin}/assets/index-c3d4.css` }) });
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000); expect(reload).toHaveBeenCalledTimes(1);
    start(); failed({ target: file("link", { rel: "stylesheet", href: `${origin}/assets/index-c3d4.css` }) });
    vi.advanceTimersByTime(2900); expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200); expect(reload).toHaveBeenCalledTimes(2);
  });

  it("does not depend on scripts of others, on preloads or on errors in the code", () => {
    failed({ target: file("script", { src: "https://static.cloudflareinsights.com/beacon.min.js" }) });
    failed({ target: file("link", { rel: "modulepreload", href: `${origin}/assets/vendor-a1b2.js` }) });
    failed({ target: file("link", { rel: "icon", href: `${origin}/hotfy/fav-64.png` }) });
    failed({ target: window });
    vi.advanceTimersByTime(60_000); expect(reload).not.toHaveBeenCalled();
  });

  it("leaves it to the app once it is on screen", () => {
    document.body.innerHTML = '<div id="root"><main>Notas</main></div>';
    failed({ target: file("link", { rel: "stylesheet", href: `${origin}/assets/Slides-a1b2.css` }) });
    vi.advanceTimersByTime(60_000); expect(reload).not.toHaveBeenCalled();
  });

  it("stops after many times in a row and offers to try again", () => {
    for (let i = 0; i < 20; i++) { start(); failed({ target: entry() }); vi.advanceTimersByTime(3000); }
    expect(reload).toHaveBeenCalledTimes(20);
    start(); failed({ target: entry() }); vi.advanceTimersByTime(60_000);
    expect(reload).toHaveBeenCalledTimes(20);
    expect(document.getElementById("app-preloader-label")).toHaveTextContent("Não foi possível carregar. Tentar de novo");
    expect(document.querySelector(".app-preloader-spinner")).toBeNull();
  });

  it("does not go on forever when it cannot keep count", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("blocked"); } });
    failed({ target: entry() }); vi.advanceTimersByTime(60_000); vi.unstubAllGlobals();
    expect(reload).not.toHaveBeenCalled(); expect(document.querySelector("button")).toHaveTextContent("Tentar de novo");
  });
});
