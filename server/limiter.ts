// In-memory rate limits (SEC-39). A restart resets them, which is accepted at this scale.
import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { AppEnv } from "./types.ts";

const MINUTE = 60_000;
const HOUR = 3_600_000;
export const PER_IP_PER_MINUTE = 10;
export const FAILED_CODES_PER_HOUR = 30;
/** Far above what a person does; a runaway or hostile client stops here. */
export const WRITES_PER_MINUTE = 300;

/** IPv4 as is; IPv6 by its /64. */
export function ipKey(address: string): string {
  const ip = address.trim().toLowerCase().replace(/%.*$/, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return mapped[1]!;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(gap).fill("0"), ...right];
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":");
}

/**
 * The caller's address. The only way in is through the Caddy in front (the port is published on
 * loopback), which appends the real client to X-Forwarded-For, so the last entry is the one to trust.
 */
export function clientIp(c: Context<AppEnv>): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (forwarded) return forwarded;
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function createLimiter(now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let failedCodes: number[] = [];
  const writes = new Map<string, { since: number; count: number }>();

  return {
    /** Records a request; false when this address has used up its minute. */
    allow(address: string): boolean {
      const t = now();
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.at(-1)! <= t - MINUTE) hits.delete(k);
      }
      const key = ipKey(address);
      const recent = (hits.get(key) ?? []).filter((at) => at > t - MINUTE);
      if (recent.length >= PER_IP_PER_MINUTE) return false;
      recent.push(t);
      hits.set(key, recent);
      return true;
    },
    /** Records a change by a signed-in person; false once they have used up the minute. */
    allowWrite(userId: string): boolean {
      const t = now();
      const window = writes.get(userId);
      if (!window || window.since <= t - MINUTE) {
        writes.set(userId, { since: t, count: 1 });
        return true;
      }
      return ++window.count <= WRITES_PER_MINUTE;
    },
    codesPaused(): boolean {
      failedCodes = failedCodes.filter((at) => at > now() - HOUR);
      return failedCodes.length >= FAILED_CODES_PER_HOUR;
    },
    codeFailed(): void {
      failedCodes.push(now());
    },
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
