// /care (docs/spec/16): a specialist's children, family by family. Each family is asked on its
// own, through that family's membership; nothing is joined across families (SEC-47).
import { Link, Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { FamilySummary } from "../../../shared/api.ts";
import { Avatar } from "../../components/Avatar";
import { LoadError, Loading } from "../../components/Status";
import { useChildren, useMe } from "../../lib/queries";
import "./care.css";

function FamilyCases({ family, named }: { family: FamilySummary; named: boolean }) {
  const { t } = useTranslation();
  const children = useChildren(family.id);
  if (children.isError) return <LoadError retry={() => void children.refetch()} />;
  if (!children.data) return <Loading />;
  return (
    <section className="stack" aria-label={family.name}>
      {named && <h2>{family.name}</h2>}
      <ul className="list">
        {children.data.map((c) => (
          <li key={c.id}>
            <Link
              className="card card--link"
              to={`/care/child/${c.id}?f=${family.id}`}
              aria-label={`${c.name} · ${t("care.childShell")}`}
            >
              <Avatar child={c} familyId={family.id} />
              <span>{c.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CaseloadScreen() {
  const { t } = useTranslation();
  const me = useMe();
  if (me.isError) return <LoadError retry={() => void me.refetch()} />;
  if (!me.data) return <Loading />;
  const families = me.data.families.filter((f) => f.role === "specialist");
  // Not a specialist anywhere: nothing to show here.
  if (families.length === 0) return <Navigate to="/" replace />;
  return (
    <div className="page">
      <h1>{t("care.caseload")}</h1>
      {families.map((f) => (
        <FamilyCases key={f.id} family={f} named={families.length > 1} />
      ))}
    </div>
  );
}
