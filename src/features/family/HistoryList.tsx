// "Ιστορικό ασφαλείας": who changed who may see what, newest first.
import { useTranslation } from "react-i18next";
import { useHistory } from "../../lib/queries";

export function HistoryList({ familyId, timezone }: { familyId: string; timezone: string }) {
  const { t, i18n } = useTranslation();
  const rows = useHistory(familyId);
  const when = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  });
  return (
    <section className="stack" aria-label={t("history.title")}>
      <h2>{t("history.title")}</h2>
      {rows.isError && <p className="meta">{t("app.needsConnection")}</p>}
      <ul className="list">
        {rows.data?.map((r) => (
          <li key={r.id} className="card">
            <span>
              {t(`history.actions.${r.action.replace(/\./g, "_")}`, { defaultValue: r.action })}
              {r.target && `: ${r.target}`}
              <br />
              <span className="meta">
                {[r.actor, when.format(new Date(r.at))].filter(Boolean).join(" · ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
