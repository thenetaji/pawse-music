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

/** Notes when a step of the launch finished; only the first time counts. */
export function mark(step: string): void {
  if (sent || marks.some(([s]) => s === step)) return;
  marks.push([step, performance.now()]);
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
