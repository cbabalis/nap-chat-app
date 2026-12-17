/** Same-origin JSON calls. The session is an HttpOnly cookie, so there is nothing to attach. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function api<T = unknown>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  payload?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: payload === undefined ? undefined : { "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return answer<T>(res);
}

/** A photo goes as the JPEG itself; the server gives back its id. */
export async function uploadPhoto(familyId: string, childId: string, photo: Blob): Promise<string> {
  const res = await fetch(`/api/families/${familyId}/photos?childId=${childId}`, {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: photo,
  });
  return (await answer<{ id: string }>(res)).id;
}

export const photoUrl = (familyId: string, photoId: string) =>
  `/api/families/${familyId}/photos/${photoId}`;

async function answer<T>(res: Response): Promise<T> {
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const code = (data as { error?: string } | null)?.error ?? "unknown";
    throw new ApiError(res.status, code);
  }
  return data as T;
}
