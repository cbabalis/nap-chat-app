// Ending this device's session: the local copy goes with it (SEC-29).
import { dropDb } from "../sync/db";
import { forgetMe } from "./cache";
import { dropPush } from "./push";

export async function forgetSession(userId: string | undefined) {
  forgetMe();
  await dropPush().catch(() => {});
  if (userId) await dropDb(userId);
}
