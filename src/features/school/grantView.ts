// A child as a teacher sees it (docs/spec/09): only the granted trackers and meal slots are on,
// so every logging screen shows exactly what the server would accept.
import type { Child } from "../../../shared/api.ts";
import { inWindow, type TeacherGrant } from "../../../shared/grant.ts";
import { local } from "../../../shared/time.ts";
import { mealSlots } from "../today/tiles";

export function grantView(child: Child, grant: TeacherGrant): Child {
  const slots = mealSlots(child).filter((s) => !grant.slots || grant.slots.includes(s.key));
  return {
    ...child,
    trackers: child.trackers.map((x) => ({
      ...x,
      enabled: x.enabled && (grant.trackers as string[]).includes(x.key),
      config: x.key === "meal" ? { ...x.config, slots } : x.config,
    })),
  };
}

/** Are the grant's hours on right now? */
export const grantOpen = (grant: TeacherGrant, now: number, timezone: string) => {
  const at = local(now, timezone);
  return (
    inWindow(grant, at.date, at.minutes) && (!grant.valid_until || at.date <= grant.valid_until)
  );
};

/** The things one can log for the whole class: each granted meal slot, then the other trackers. */
export function bulkTargets(
  grant: { trackers: string[]; slots?: string[] },
  slots: { key: string }[],
): { tracker: string; slot?: string }[] {
  return grant.trackers.flatMap((tracker) =>
    tracker === "meal"
      ? slots
          .filter((s) => !grant.slots || grant.slots.includes(s.key))
          .map((s) => ({ tracker, slot: s.key }))
      : [{ tracker }],
  );
}
