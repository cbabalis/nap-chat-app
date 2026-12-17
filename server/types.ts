import type { Member } from "../shared/policy.ts";
import type { Config } from "./config.ts";
import type { Sql } from "./db.ts";
import type { Hub } from "./events.ts";
import type { Limiter } from "./limiter.ts";

export interface SessionUser {
  userId: string;
  tokenHash: Buffer;
  issuedBy: string | null;
}

export interface Membership extends Member {
  familyId: string;
  userId: string;
  timezone: string;
}

/** What every handler can reach through `c.get(...)`. */
export type AppEnv = {
  Variables: {
    sql: Sql;
    config: Config;
    limiter: Limiter;
    events: Hub;
    /** Set by the one handler whose answer may be cached (photos). */
    cacheable?: boolean;
    /** Set for every non-public route. */
    user: SessionUser;
    /** Set for every 'member' route. */
    member: Membership;
  };
};
