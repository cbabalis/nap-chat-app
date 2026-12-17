// Στόχοι (docs/spec/16): a child's goals and exercises, for the parents.
import { Link, Navigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../components/Avatar";
import { LoadError, Loading } from "../../components/Status";
import { useCare, useCareNotes, useCarePlan } from "../../lib/queries";
import { useFamilyData } from "../family/useFamilyData";
import { GoalsPanel } from "./GoalsPanel";
import { NotesPanel } from "./NotesPanel";
import "./care.css";

export function ChildGoalsScreen() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { me, family, children, self, may } = useFamilyData();
  const plan = useCarePlan(family.data?.id);
  const notes = useCareNotes(family.data?.id);
  const team = useCare(family.data?.id, may("viewCare"));
  if (family.isError || children.isError || plan.isError || notes.isError) {
    return (
      <LoadError
        retry={() => {
          void family.refetch();
          void children.refetch();
          void plan.refetch();
          void notes.refetch();
        }}
      />
    );
  }
  if (!family.data || !children.data || !plan.data || !notes.data || !self || !me) {
    return <Loading />;
  }
  const child = children.data.find((c) => c.id === id);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: family.data.timezone }).format(
    new Date(),
  );
  if (!child || !may("manageChildren")) return <Navigate to="/family" replace />;
  return (
    <div className="page">
      <Link className="btn btn--text" to={`/family/children/${child.id}`}>
        {child.name}
      </Link>
      <div className="care__head">
        <Avatar child={child} familyId={family.data.id} />
        <h1>{t("care.goals")}</h1>
      </div>
      <GoalsPanel
        familyId={family.data.id}
        child={child}
        plan={plan.data}
        member={self}
        userId={me.user.id}
        timezone={family.data.timezone}
      />
      <NotesPanel
        familyId={family.data.id}
        child={child}
        notes={notes.data}
        plan={plan.data}
        userId={me.user.id}
        specialist={false}
        // whoever can read a question now: not paused, not ended, given this child
        team={(team.data ?? []).filter(
          (m) =>
            !m.grant.paused &&
            m.grant.valid_until >= today &&
            (m.childIds === null || m.childIds.includes(child.id)),
        )}
        today={today}
      />
    </div>
  );
}
