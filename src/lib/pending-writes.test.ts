import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { countWrites, writesSettled } from "./pending-writes";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A server that answers when told to. */
function server() {
  const answers: (() => void)[] = [];
  const fetcher = vi.fn(() => new Promise<Response>(resolve => answers.push(() => resolve(new Response("ok")))));
  return { send: countWrites(fetcher as typeof fetch), fetcher, answer: () => answers.shift()!() };
}
const settled = (limit?: number) => { const done = vi.fn(); void writesSettled(1200, limit).then(done); return done; };

it("waits for what is being saved, and for a while after that", async () => {
  const { send, answer } = server(), done = settled();
  // It is saved a moment after the page was left.
  await vi.advanceTimersByTimeAsync(850);
  void send("/rest/v1/notes", { method: "PATCH", body: "{}" });
  await vi.advanceTimersByTimeAsync(5000);
  expect(done).not.toHaveBeenCalled();
  answer();
  await vi.advanceTimersByTimeAsync(1000);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(400);
  expect(done).toHaveBeenCalled();
});

it("does not wait for what is only being read, nor forever", async () => {
  const { send } = server(), reading = settled();
  void send("/rest/v1/notes"); void send(new Request("https://example.com/file", { method: "HEAD" }));
  await vi.advanceTimersByTimeAsync(1400);
  expect(reading).toHaveBeenCalled();
  void send(new Request("https://example.com/file", { method: "POST" }));
  const stuck = settled(20_000);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(stuck).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1200);
  expect(stuck).toHaveBeenCalled();
});

it("sends everything as it was, and passes on what fails", async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), options = { method: "POST", headers: { test: "same" } };
  await expect(countWrites(fetcher)("/rest/v1/notes", options)).rejects.toThrow("Failed to fetch");
  expect(fetcher).toHaveBeenCalledWith("/rest/v1/notes", options);
});
