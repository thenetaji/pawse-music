import { logEvent } from "./diagnostics";

type Startup = {
  startTime?: number;
  executeJavaScriptBundleEntryPointStart?: number;
};

// React Native's own launch marks, where the build has them: when the app process started and when the JS began.
const native = (performance as unknown as { rnStartupTiming?: Startup })
  .rnStartupTiming;

const marks: [string, number][] = [];
let sent = false;
const seen = new Set<string>();
const waiting = new Map<string, Set<() => void>>();

/** Notes when a step of the launch finished; only the first time counts. */
export function mark(step: string): void {
  if (!seen.has(step)) {
    seen.add(step);
    for (const cb of waiting.get(step) ?? []) cb();
    waiting.delete(step);
  }
  if (sent || marks.some(([s]) => s === step)) return;
  marks.push([step, performance.now()]);
}

/** Calls back when a step of the launch is done, at once if it already is. */
export function whenMarked(step: string, cb: () => void): () => void {
  if (seen.has(step)) {
    cb();
    return () => {};
  }
  const list = waiting.get(step) ?? new Set();
  waiting.set(step, list.add(cb));
  return () => void list.delete(cb);
}

/** Writes one Diagnostics line, "startup js 1.4 s · library 2.1 s · home 3.8 s", counted from the app's start. */
export function reportStartup(): void {
  if (sent) return;
  sent = true;
  const base = native?.startTime ?? marks[0]?.[1] ?? performance.now();
  const steps: [string, number][] = [];
  if (native?.executeJavaScriptBundleEntryPointStart)
    steps.push(["js", native.executeJavaScriptBundleEntryPointStart]);
  steps.push(...marks);
  const text = steps
    .map(([s, at]) => `${s} ${((at - base) / 1000).toFixed(1)} s`)
    .join(" · ");
  logEvent(
    "startup",
    native?.startTime ? text : `${text} (from the first screen)`,
  );
}
