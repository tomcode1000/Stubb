/**
 * Keeps the background loop alive. A network call with no time limit can wait forever; the loop never
 * starts a run while one is going, so one hung call used to stop every payment check without a word.
 */

type Fetch = typeof fetch;

/** Gives every request a time limit, unless the caller already set its own signal. */
export function fetchWithTimeout(inner: Fetch, ms: number): Fetch {
  return ((input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) =>
    inner(input, init?.signal ? init : { ...init, signal: AbortSignal.timeout(ms) })) as Fetch;
}

export interface LoopOptions {
  everyMs: number;
  /** A run still going after this long is logged and the next one may start. */
  stuckMs: number;
  log: (msg: string) => void;
  now?: () => number;
}

/** Runs `run` every `everyMs`, never two at once, unless one is stuck past `stuckMs`. Returns a stop function. */
export function startLoop(run: () => Promise<void>, o: LoopOptions): () => void {
  const now = o.now ?? Date.now;
  let started: number | undefined;
  let gen = 0;
  const step = async () => {
    if (started !== undefined) {
      if (now() - started < o.stuckMs) return;
      o.log(`tick: a run has been going for ${Math.round((now() - started) / 1000)} s; starting a new one`);
    }
    const mine = ++gen;
    started = now();
    try {
      await run();
    } catch (e) {
      o.log(`tick: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (mine === gen) started = undefined; // a stuck run that finishes late doesn't clear a newer one
    }
  };
  const timer = setInterval(step, o.everyMs);
  return () => clearInterval(timer);
}
