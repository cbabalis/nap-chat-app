import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv } from "./types.ts";

/** Thrown anywhere in a handler; app.onError turns it into `{ error: code }`. */
export class HttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 429;
  constructor(status: HttpError["status"], code: string) {
    super(code);
    this.name = "HttpError";
    this.status = status;
  }
}

/** JSON only (SEC-37), validated against a strict schema (SEC-03, SEC-06). */
export async function body<T extends z.ZodType>(
  c: Context<AppEnv>,
  schema: T,
): Promise<z.output<T>> {
  const type = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") throw new HttpError(415, "json_only");
  let raw: unknown;
  try {
    raw = JSON.parse(await c.req.text());
  } catch {
    throw new HttpError(400, "invalid");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, "invalid");
  return parsed.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);
