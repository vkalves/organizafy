import { act, cleanup, render, screen } from "@testing-library/react";
import { Suspense, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { countWrites } from "./pending-writes";
import { lazyPage } from "./lazy-page";

const reload = vi.fn(), site = vi.fn();
const missing = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/Notas-a1b2.js"));
const found = () => Promise.resolve({ default: () => <h1>Notas</h1> });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function open(load: () => Promise<{ default: ComponentType }>) {
  const Page = lazyPage(load);
  const view = render(<ErrorBoundary><Suspense fallback="Carregando..."><Page /></Suspense></ErrorBoundary>);
  // The answer about the file, and then what takes its place.
  await pass(0); await pass(0);
  return view;
}

beforeEach(() => {
  vi.useFakeTimers(); sessionStorage.clear(); reload.mockReset(); site.mockReset().mockResolvedValue(new Response(null));
  vi.stubGlobal("location", { ...window.location, reload }); vi.stubGlobal("fetch", site);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("a page that is loaded when it is opened", () => {
  it("is just shown when its file is there", async () => {
    await open(found);
    expect(screen.getByRole("heading")).toHaveTextContent("Notas");
    await pass(60_000);
    expect(reload).not.toHaveBeenCalled(); expect(site).not.toHaveBeenCalled();
  });

  it.each([
    ["Chrome", "Failed to fetch dynamically imported module: https://example.com/assets/Notas-a1b2.js"],
    ["Firefox", "error loading dynamically imported module: https://example.com/assets/Notas-a1b2.js"],
    ["Safari", "Importing a module script failed."],
    ["the styles", "Unable to preload CSS for /assets/Notas-a1b2.css"],
  ])("loads the app again, once, when the file is gone after a release (%s)", async (_, message) => {
    await open(() => Promise.reject(new TypeError(message)));
    await pass(1000);
    expect(screen.getByText("Carregando...")).toBeVisible(); expect(reload).not.toHaveBeenCalled();
    await pass(400);
    expect(reload).toHaveBeenCalledTimes(1); expect(screen.queryByText(/não carregou/)).toBeNull();
    await pass(60_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not cut what the page that was left is still saving", async () => {
    let answer = () => {};
    const send = countWrites(() => new Promise<Response>(resolve => { answer = () => resolve(new Response("ok")); }));
    await open(missing);
    void send("/rest/v1/notes", { method: "PATCH" });
    await pass(8000);
    expect(reload).not.toHaveBeenCalled();
    answer(); await pass(1400);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows the page, without loading the app again, when its file was missing only for a moment", async () => {
    let times = 0; const load = vi.fn(() => ++times < 3 ? missing() : found());
    await open(load); await pass(1400);
    expect(screen.getByRole("heading")).toHaveTextContent("Notas"); expect(reload).not.toHaveBeenCalled();
  });

  it("does not wait again when that page is opened another time", async () => {
    let times = 0; const Page = lazyPage(() => ++times < 3 ? missing() : found());
    const app = (shown: boolean) => <Suspense fallback="Carregando...">{shown ? <Page /> : <p>Outra</p>}</Suspense>;
    const { rerender } = render(app(true)); await pass(0); await pass(1400);
    rerender(app(false)); expect(screen.getByText("Outra")).toBeVisible();
    rerender(app(true)); await pass(0); await pass(0);
    expect(screen.getByRole("heading")).toHaveTextContent("Notas");
  });

  it("waits for the connection to come back, instead of changing the app for the error page of the browser", async () => {
    let online = false; site.mockImplementation(() => online ? Promise.resolve(new Response(null)) : Promise.reject(new TypeError("Failed to fetch")));
    await open(() => online ? found() : missing()); await pass(1400);
    expect(screen.getByText("Sem conexão. Tentando de novo...")).toBeVisible(); expect(reload).not.toHaveBeenCalled();
    await pass(9000); online = true; await pass(3100);
    expect(screen.getByRole("heading")).toHaveTextContent("Notas"); expect(reload).not.toHaveBeenCalled();
  });

  it("stops when another page is opened meanwhile", async () => {
    const { unmount } = await open(missing); await pass(500); unmount(); await pass(60_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the error after many times in a row, and starts over later", async () => {
    for (let i = 0; i < 20; i++) { const { unmount } = await open(missing); await pass(3300); expect(reload).toHaveBeenCalledTimes(i + 1); unmount(); }
    await open(missing); await pass(3300);
    expect(reload).toHaveBeenCalledTimes(20); expect(screen.getByRole("heading")).toHaveTextContent("Algo não carregou corretamente");
    cleanup(); await pass(120_000);
    await open(missing); await pass(1400);
    expect(reload).toHaveBeenCalledTimes(21);
  });

  it("shows the error at once when it cannot keep count, or when the page itself is broken", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("blocked"); }, clear: () => undefined });
    const { unmount } = await open(missing);
    expect(screen.getByRole("heading")).toHaveTextContent("Algo não carregou corretamente"); unmount();
    vi.unstubAllGlobals();
    await open(() => Promise.reject(new ReferenceError("nota is not defined")));
    expect(screen.getByText(/nota is not defined/)).toBeInTheDocument(); expect(reload).not.toHaveBeenCalled();
  });
});
