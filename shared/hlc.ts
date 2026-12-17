// Hybrid logical clock, shared by server and browser. Full behaviour (tick, clamp) lands in M4;
// the format is fixed now so nothing stored has to be migrated: "<ms>-<counter>-<deviceId>".

export interface Hlc {
  ms: number;
  counter: number;
  device: string;
}

export function formatHlc(h: Hlc): string {
  return `${h.ms}-${h.counter}-${h.device}`;
}

export function parseHlc(s: string): Hlc | null {
  const m = /^(\d{1,15})-(\d{1,6})-([A-Za-z0-9_]{1,32})$/.exec(s);
  if (!m) return null;
  return { ms: Number(m[1]), counter: Number(m[2]), device: m[3]! };
}

/** The next clock after everything this device has seen: max(now, last + 1) (docs/spec/06). */
export function tickHlc(last: string | undefined, now: number, device: string): string {
  const prev = last ? parseHlc(last) : null;
  if (!prev || now > prev.ms) return formatHlc({ ms: now, counter: 0, device });
  return formatHlc({ ms: prev.ms, counter: prev.counter + 1, device });
}

/** Orders two clocks; a missing or unreadable one is older than any real one. */
export function compareHlc(a: string | undefined, b: string | undefined): number {
  const x = a ? parseHlc(a) : null;
  const y = b ? parseHlc(b) : null;
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  return (
    x.ms - y.ms || x.counter - y.counter || (x.device < y.device ? -1 : x.device > y.device ? 1 : 0)
  );
}

export const MAX_CLOCK_SKEW_MS = 2 * 60_000;

/** SEC-15: a clock from the future is pulled back to `now`, so it cannot win for ever. */
export function clampHlc(clock: string, now: number): string | null {
  const h = parseHlc(clock);
  if (!h) return null;
  return h.ms > now + MAX_CLOCK_SKEW_MS ? formatHlc({ ...h, ms: now, counter: 0 }) : clock;
}
