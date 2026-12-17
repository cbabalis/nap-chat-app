// "Ημέρα / Εβδομάδα" in the header of both (docs/spec/07).
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

export function ViewToggle({
  view,
  day,
  week,
}: {
  view: "day" | "week";
  day: string;
  week: string;
}) {
  const { t } = useTranslation();
  const item = (key: "day" | "week", to: string, label: string) => (
    <Link to={to} className="chip" aria-current={view === key ? "page" : undefined} replace>
      {label}
    </Link>
  );
  return (
    <nav className="view-toggle" aria-label={t("week.views")}>
      {item("day", `/day/${day}`, t("day.dayView"))}
      {item("week", `/week/${week}`, t("day.weekView"))}
    </nav>
  );
}
