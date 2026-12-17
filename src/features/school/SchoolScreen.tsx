// Σχολείο (docs/spec/09): a teacher's granted children in this family, what is logged for them
// today, a line about home when the parents allow it, and class-wide entry for several at once.
import { useQuery } from "@tanstack/react-query";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import type { HomeSummary } from "../../../shared/api.ts";
import { isScoped } from "../../../shared/policy.ts";
import { clock, hhmm, local } from "../../../shared/time.ts";
import { TRACKERS } from "../../../shared/trackers.ts";
import { Avatar } from "../../components/Avatar";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { formatMinutes } from "../../lib/duration";
import { useChildren, useFamily, useMe } from "../../lib/queries";
import { pickChild } from "../../lib/pickedChild";
import { useNow } from "../../lib/useNow";
import { localDb } from "../../sync/db";
import { mealSlots, slotName } from "../today/tiles";
import { bulkTargets, grantOpen, grantView } from "./grantView";
import { FamilyPicker } from "./FamilyPicker";
import "./school.css";

export function SchoolScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // back from class-wide entry: how many it was for
  const logged = (useLocation().state as { logged?: number } | null)?.logged;
  const me = useMe().data;
  const familyId = me?.lastFamilyId;
  const family = useFamily(familyId);
  const children = useChildren(familyId);
  const now = useNow();
  const db = me ? localDb(me.user.id) : null;
  const grant = family.data?.grant ?? null;
  const timezone = family.data?.timezone ?? "UTC";
  const today = local(now, timezone).date;
  const entries = useLiveQuery(async () => {
    if (!db || !familyId) return [];
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const rows = await db.entries.where("family_id").equals(familyId).toArray();
    return rows.filter((e) => !e.deleted_at && e.start_at >= since);
  }, [db, familyId]);
  const home = useQuery({
    queryKey: ["family", familyId, "home-summary"],
    queryFn: () => api<HomeSummary[]>("GET", `/api/families/${familyId}/home-summary`),
    enabled: !!grant?.home_summary,
    refetchInterval: 5 * 60_000,
  });

  if (family.isError || children.isError) {
    return <LoadError retry={() => void Promise.all([family.refetch(), children.refetch()])} />;
  }
  if (!me || !family.data || !children.data || !entries) return <Loading />;
  // Not a teacher here: this family's day is on Today.
  if (!isScoped(family.data) || !grant) return <Navigate to="/" replace />;

  const kids = children.data.map((c) => grantView(c, grant));
  const open = grantOpen(grant, now, timezone);
  const todays = entries.filter((e) => local(Date.parse(e.start_at), timezone).date === today);
  const slots = [...new Map(kids.flatMap(mealSlots).map((s) => [s.key, s] as const)).values()];
  const targets = bulkTargets(grant, slots);
  const label = (x: { tracker: string; slot?: string }) => {
    const slot = slots.find((s) => s.key === x.slot);
    return (
      slot ? slotName(t, slot) : t(TRACKERS[x.tracker as keyof typeof TRACKERS].labelKey)
    ).replaceAll("­", "");
  };

  return (
    <div className="page school">
      <h1>{t("school.title")}</h1>
      <FamilyPicker />
      <p className="meta">
        {t("school.hours", {
          from: grant.start,
          to: grant.end,
          days: grant.weekdays.map((d) => t(`onboarding.weekdays.${d}`)).join(" "),
        })}
      </p>
      {logged !== undefined && (
        <p className="tip" role="status">
          {t("school.logged", { count: logged })}
        </p>
      )}
      {!open && (
        <p className="tip" role="status">
          {t("school.outsideHoursAt", { from: grant.start, to: grant.end })}
        </p>
      )}

      {open && kids.length > 1 && targets.length > 0 && (
        <section className="stack" aria-labelledby="school-class">
          <h2 id="school-class">{t("school.forWholeClass")}</h2>
          <div className="school__bulk">
            {targets.map((x) => (
              <Link
                key={`${x.tracker}:${x.slot ?? ""}`}
                className="btn btn--secondary"
                to={`/school/bulk/${x.tracker}${x.slot ? `/${x.slot}` : ""}`}
              >
                {label(x)}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="stack" aria-labelledby="school-children">
        <h2 id="school-children">{t("school.children")}</h2>
        <p className="meta">{t("school.onlyInvited")}</p>
        <ul className="list">
          {kids.map((child) => {
            const mine = todays.filter((e) => e.child_id === child.id);
            const summary = home.data?.find((h) => h.childId === child.id);
            const done = targets
              .map((x) => {
                const e = mine.find(
                  (e) => e.tracker_key === x.tracker && (!x.slot || e.slot_key === x.slot),
                );
                return e ? `${label(x)} ${clock(Date.parse(e.start_at), timezone)}` : null;
              })
              .filter(Boolean);
            return (
              <li key={child.id}>
                <button
                  type="button"
                  className="card school__child"
                  onClick={() => {
                    pickChild(child.id);
                    void navigate("/");
                  }}
                >
                  <Avatar child={child} familyId={family.data!.id} />
                  <span className="stack">
                    <strong>{child.name}</strong>
                    {summary && (
                      <span className="meta">
                        {t("school.home", {
                          woke: summary.wokeAt === null ? "–" : hhmm(summary.wokeAt),
                          sleep:
                            summary.sleepMinutes === null
                              ? "–"
                              : formatMinutes(t, summary.sleepMinutes),
                          count: summary.meals,
                        })}
                      </span>
                    )}
                    <span className="meta">
                      {done.length ? done.join(" · ") : t("school.nothingYet")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
