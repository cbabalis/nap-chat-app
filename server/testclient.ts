// Drives the real app through app.request() as different people.
import { createApp } from "./app.ts";
import { createSigninCode } from "./auth.ts";
import { createOwnerLink } from "./invites.ts";
import { createTestDb } from "./testdb.ts";
import type { CreatedInvite, Me } from "../shared/api.ts";
import type { CreateInvite } from "../shared/schemas.ts";

let requests = 0;

export async function createHarness() {
  const t = await createTestDb();
  const app = createApp({ config: t.config, sql: t.sql, log: () => {} });

  /** `cookie` is a jar of one: whoever is holding this client. */
  function client(cookie = "") {
    const self = {
      get cookie() {
        return cookie;
      },
      async request(method: string, path: string, payload?: unknown) {
        requests++;
        const headers: Record<string, string> = {
          origin: t.config.origin,
          // a new address every time, so only the limiter tests meet the limiter
          "x-forwarded-for": `10.${(requests >> 16) & 255}.${(requests >> 8) & 255}.${requests & 255}`,
        };
        if (cookie) headers.cookie = cookie;
        if (payload !== undefined) headers["content-type"] = "application/json";
        const res = await app.request(path, {
          method,
          headers,
          body: payload === undefined ? undefined : JSON.stringify(payload),
        });
        const set = res.headers.get("set-cookie");
        if (set) cookie = set.split(";")[0]!;
        return res;
      },
      get: (path: string) => self.request("GET", path),
      post: (path: string, payload?: unknown) => self.request("POST", path, payload),
      put: (path: string, payload?: unknown) => self.request("PUT", path, payload),
      patch: (path: string, payload?: unknown) => self.request("PATCH", path, payload),
      delete: (path: string, payload?: unknown) => self.request("DELETE", path, payload),
      upload: (path: string, bytes: Uint8Array, type = "image/jpeg") =>
        app.request(path, {
          method: "POST",
          headers: { origin: t.config.origin, cookie, "content-type": type },
          body: bytes as Uint8Array<ArrayBuffer>,
        }),
      me: async () => (await (await self.get("/api/me")).json()) as Me,
    };
    return self;
  }
  type Client = ReturnType<typeof client>;

  const tokenOf = (url: string) => url.split("#")[1]!;

  async function newOwner(name = "Αντώνης") {
    const owner = client();
    const token = tokenOf(await createOwnerLink(t.sql, t.config.origin));
    const res = await owner.post("/api/invites/accept", { token, name });
    if (res.status !== 200) throw new Error(`owner accept ${res.status}`);
    return owner;
  }

  const familyInput = (child = "Νίκος") => ({
    familyName: `Οικογένεια του ${child}`,
    timezone: "Europe/Athens",
    child: { name: child, birthDate: "2022-05-01", school: null },
    trackers: ["wake", "sleep", "meal", "snack", "activity"],
  });

  async function newFamily(owner: Client, child?: string): Promise<string> {
    const res = await owner.post("/api/families", familyInput(child));
    if (res.status !== 201) throw new Error(`family ${res.status}`);
    return ((await res.json()) as { id: string }).id;
  }

  const inviteInput = (over: Partial<CreateInvite> = {}): CreateInvite => ({
    role: "parent",
    label: null,
    childIds: null,
    historyDays: null,
    expiresInHours: 168,
    ...over,
  });

  async function invite(by: Client, familyId: string, over: Partial<CreateInvite> = {}) {
    const res = await by.post(`/api/families/${familyId}/invites`, inviteInput(over));
    if (res.status !== 201) throw new Error(`invite ${res.status}`);
    const created = (await res.json()) as CreatedInvite;
    return { ...created, token: tokenOf(created.url) };
  }

  async function join(token: string, name: string) {
    const c = client();
    const res = await c.post("/api/invites/accept", { token, name });
    if (res.status !== 200) throw new Error(`join ${res.status}`);
    return c;
  }

  return {
    ...t,
    app,
    client,
    newOwner,
    newFamily,
    familyInput,
    invite,
    inviteInput,
    join,
    tokenOf,
    ownerToken: async () => tokenOf(await createOwnerLink(t.sql, t.config.origin)),
    code: (userId: string) => createSigninCode(t.sql, userId, null),
  };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;
