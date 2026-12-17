// /care/child/:id (docs/spec/16): the child's page for a specialist. For now a read-only shell:
// what they may see, until when, and the log that tells the parents they looked (SEC-46).
import { useEffect } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../components/Avatar";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { useCarePlan, useChildren, useCareNotes, useFamily, useMe } from "../../lib/queries";
import { GoalsPanel } from "./GoalsPanel";
import { NotesPanel } from "./NotesPanel";
import { ObservationsPanel } from "./ObservationsPanel";
import { formatDay, willSee } from "./scope";
import "./care.css";

export function CareChildScreen() {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const familyId = useSearchParams()[0].get("f");
  const me = useMe();
  const mine = me.data?.families.find((f) => f.id === familyId && f.role === "specialist");
  const family = useFamily(mine?.id);
  const children = useChildren(mine?.id);
  const plan = useCarePlan(mine?.id);
  const notes = useCareNotes(mine?.id);
  const child = children.data?.find((c) => c.id === id);

  // Opening the page is on the record the parents read. The server counts a re-open within
  // minutes as one look.
  useEffect(() => {
    if (!mine || !child) return;
    void api("POST", `/api/families/${mine.id}/care/views`, {
      childId: child.id,
      what: "care_page",
    }).catch(() => {});
  }, [mine, child]);

  if (me.isError || family.isError || children.isError || plan.isError || notes.isError) {
    return <LoadError retry={() => void Promise.all([me.refetch(), family.refetch()])} />;
  }
  if (!me.data) return <Loading />;
  if (!mine) return <Navigate to="/care" replace />;
  if (!family.data || !children.data || !plan.data || !notes.data) return <Loading />;
  if (!child || !family.data.care) return <Navigate to="/care" replace />;

  return (
    <div className="page">
      <Link className="btn btn--text" to="/care">
        {t("care.back")}
      </Link>
      <div className="care__head">
        <Avatar child={child} familyId={mine.id} />
        <h1>{child.name}</h1>
      </div>
      <section className="card care__consent" aria-label={t("care.youSee")}>
        <h2>{t("care.youSee")}</h2>
        <ul>
          {willSee(t, family.data.care, [child.name], i18n.language)
            .slice(1, -2)
            .map((line) => (
              <li key={line}>{line}</li>
            ))}
        </ul>
        <p className="meta">
          {t("care.validUntil", { date: formatDay(i18n.language, family.data.care.valid_until) })}
        </p>
      </section>
      <GoalsPanel
        familyId={mine.id}
        child={child}
        plan={plan.data}
        member={{
          role: "specialist",
          childIds: family.data.childIds,
          grant: family.data.care,
        }}
        userId={me.data.user.id}
        timezone={family.data.timezone}
      />
      <NotesPanel
        familyId={mine.id}
        child={child}
        notes={notes.data}
        plan={plan.data}
        userId={me.data.user.id}
        specialist
        team={[]}
        today={new Intl.DateTimeFormat("sv-SE", { timeZone: family.data.timezone }).format(
          new Date(),
        )}
      />
      <ObservationsPanel familyId={mine.id} childId={child.id} timezone={family.data.timezone} />
      <p className="meta">{t("care.viewedNote")}</p>
    </div>
  );
}
