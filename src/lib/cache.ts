// Families, children and members, kept for offline reading (docs/spec/06). Only used when the
// server cannot be reached: an answer from the server always wins.
import type { Me } from "../../shared/api.ts";
import { dropCopies, localDb } from "../sync/db";
import { api, ApiError } from "./api";

const ME = "cm.me";

const unreachable = (error: unknown) => !(error instanceof ApiError) || error.status >= 500;

function storedMe(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(ME) ?? "null") as Me | null;
  } catch {
    return null;
  }
}
export const forgetMe = () => localStorage.removeItem(ME);

export async function cachedMe(): Promise<Me | null> {
  try {
    const me = await api<Me>("GET", "/api/me");
    localStorage.setItem(ME, JSON.stringify(me));
    return me;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const was = storedMe();
      if (was) await dropCopies(was.user.id).catch(() => {});
      forgetMe();
      return null;
    }
    const stored = storedMe();
    if (stored && unreachable(error)) return stored;
    throw error;
  }
}

export async function cachedFamily<T>(
  familyId: string,
  resource: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const userId = storedMe()?.user.id;
  const key = `${familyId}/${resource}`;
  try {
    const value = await fetcher();
    // A full or unavailable local database must not break the online app.
    if (userId)
      await localDb(userId)
        .cache.put({ key, value })
        .catch(() => {});
    return value;
  } catch (error) {
    if (userId) {
      const db = localDb(userId);
      // SEC-14: access taken away means the copy goes too.
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        await db.cache.delete(key).catch(() => {});
      } else if (unreachable(error)) {
        const row = await db.cache.get(key).catch(() => undefined);
        if (row) return row.value as T;
      }
    }
    throw error;
  }
}
