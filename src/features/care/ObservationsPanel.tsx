// What the family has logged with the observation packs this specialist was given (M17): the
// latest, by pack tracker. Read through the same entry rules as every other read (SEC-44); the
// specialist logs nothing here, the parents do.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { customDef, describeAttrs } from "../../../shared/custom.ts";
import type { PullResult, ServerEntry } from "../../../shared/entries.ts";
import { api } from "../../lib/api";
import { useCustomTrackers } from "../../lib/queries";

const SHOWN = 20;

export function ObservationsPanel({
  familyId,
  childId,
  timezone,
}: {
  familyId: string;
  childId: string;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const trackers = useCustomTrackers(familyId);
  const pulled = useQuery({
    queryKey: ["family", familyId, "observations"],
    queryFn: () => api<PullResult>("GET", `/api/families/${familyId}/entries`),
  });
  if (!trackers.data || !pulled.data || trackers.data.length === 0) return null;
  const keys = new Set(trackers.data.map((x) => x.key));
  const list: ServerEntry[] = pulled.data.entries
    .filter((e) => e.child_id === childId && !e.deleted_at && keys.has(e.tracker_key))
    .sort((a, b) => b.start_at.localeCompare(a.start_at))
    .slice(0, SHOWN);
  const when = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  });
  const words = {
    scale: (n: number) => t(`fields.customScale.${n}`),
    yes: t("app.yes"),
    no: t("app.no"),
  };
  return (
    <section className="stack" aria-label={t("care.observations")}>
      <h2>{t("care.observations")}</h2>
      {list.length === 0 && <p className="meta">{t("care.observationsNone")}</p>}
      <ul className="list">
        {list.map((e) => {
          const def = customDef(e.tracker_key);
          return (
            <li key={e.id}>
              <article className="card care__card" style={{ width: "100%" }}>
                <strong>{def?.label}</strong>
                <span className="meta"> · {when.format(new Date(e.start_at))}</span>
                {def && <p className="care__sub">{describeAttrs(def, e.attrs, words)}</p>}
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
