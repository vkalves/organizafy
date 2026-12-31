let pending = 0;
let finished = 0;

/** Keeps count of what is being saved. Reading does not count. */
export function countWrites(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method === "GET" || method === "HEAD") return fetcher(input, init);
    pending++;
    try {
      return await fetcher(input, init);
    } finally {
      pending--;
      finished++;
    }
  };
}

const STEP = 200;

/**
 * Waits until nothing was being saved for a while. A page saves up to .85 s after the last change, and also when it is
 * left. A request that never ends does not hold it forever.
 */
export async function writesSettled(quiet = 1200, limit = 20_000) {
  let seen = finished;
  for (let calm = 0, waited = 0; calm < quiet && waited < limit; waited += STEP) {
    await new Promise(resolve => setTimeout(resolve, STEP));
    calm = pending || seen !== finished ? 0 : calm + STEP;
    seen = finished;
  }
}
