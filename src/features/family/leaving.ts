import { queryClient } from "../../lib/queries";
import { localDb } from "../../sync/db";
import { forgetFamily } from "../../sync/engine";

/** Families this device is leaving on purpose: losing access to them needs no warning. */
export const leftOnPurpose = new Set<string>();

/** Calls the server, then drops this device's copy of the family (SEC-14). */
export async function quitFamily(userId: string, familyId: string, call: () => Promise<unknown>) {
  leftOnPurpose.add(familyId);
  try {
    await call();
  } catch (error) {
    leftOnPurpose.delete(familyId);
    throw error;
  }
  await forgetFamily(localDb(userId), familyId);
  queryClient.removeQueries({ queryKey: ["family", familyId] });
  await queryClient.invalidateQueries({ queryKey: ["me"] });
}
