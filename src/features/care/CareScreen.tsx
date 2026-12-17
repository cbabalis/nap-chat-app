// Ομάδα φροντίδας (docs/spec/16): the specialists the family has let in, what each can see, when
// they last looked, and a way to change, pause or end it.
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { CareMember } from "../../../shared/api.ts";
import { Initial } from "../../components/Avatar";
import { ConfirmSheet } from "../../components/ConfirmSheet";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { refreshFamily, useCare } from "../../lib/queries";
import { useFamilyData } from "../family/useFamilyData";
import { CareAccessSheet } from "./CareAccessSheet";
import { formatDay, scopeLine } from "./scope";
import "./care.css";

export function CareScreen() {
  const { t, i18n } = useTranslation();
  const { family, children, may } = useFamilyData();
  const familyId = family.data?.id;
  const team = useCare(familyId, may("viewCare"));
  const [editing, setEditing] = useState<CareMember>();
  const [removing, setRemoving] = useState<CareMember>();
  const pause = useMutation({
    mutationFn: (v: { userId: string; paused: boolean }) =>
      api("PUT", `/api/families/${familyId}/care/${v.userId}`, { paused: v.paused }),
    onSettled: () => refreshFamily(familyId!),
  });

  if (family.data && !may("viewCare")) return <Navigate to="/family" replace />;
  if (team.isError || family.isError) {
    return (
      <LoadError
        retry={() => {
          void team.refetch();
          void family.refetch();
        }}
      />
    );
  }
  if (!team.data || !family.data || !children.data) return <Loading />;

  const timezone = family.data.timezone;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const when = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  });

  return (
    <div className="page">
      <h1>{t("care.careTeam")}</h1>
      <p className="muted">{t("care.intro")}</p>
      {team.data.length === 0 && <p className="meta">{t("care.none")}</p>}
      <ul className="list">
        {team.data.map((m) => {
          const name = m.label ?? m.displayName;
          const ended = m.grant.valid_until < today;
          return (
            <li key={m.userId}>
              <article className="card care__card" style={{ width: "100%" }}>
                <div className="care__head">
                  <Initial name={name} color={m.color} />
                  <span>
                    {name}
                    {m.grant.paused && <span className="care__badge"> {t("care.paused")}</span>}
                    {ended && <span className="care__badge"> {t("care.expired")}</span>}
                    <br />
                    <span className="meta">
                      {t(`care.disciplines.${m.grant.discipline}`)} · {m.grant.title}
                    </span>
                  </span>
                </div>
                <p className="meta care__sub">{scopeLine(t, m.grant)}</p>
                <p className="meta care__sub">
                  {t("grant.until", { date: formatDay(i18n.language, m.grant.valid_until) })} ·{" "}
                  {m.lastViewed
                    ? t("care.lastViewed", { when: when.format(new Date(m.lastViewed)) })
                    : t("care.neverViewed")}
                </p>
                <div className="care__actions">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setEditing(m)}
                  >
                    {t("care.editAccess")}
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={pause.isPending}
                    onClick={() => pause.mutate({ userId: m.userId, paused: !m.grant.paused })}
                  >
                    {t(m.grant.paused ? "care.resume" : "care.pause")}
                  </button>
                  <button
                    type="button"
                    className="btn btn--destructive"
                    onClick={() => setRemoving(m)}
                  >
                    {t("care.remove")}
                  </button>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
      <Link className="btn" to="/family/invite" state={{ role: "specialist" }}>
        {t("care.invite")}
      </Link>
      {editing && (
        <CareAccessSheet
          key={editing.userId}
          familyId={family.data.id}
          member={editing}
          childList={children.data}
          today={today}
          onClose={() => setEditing(undefined)}
        />
      )}
      {removing && (
        <ConfirmSheet
          title={t("care.remove")}
          action={t("care.removeAction")}
          run={async () => {
            await api("DELETE", `/api/families/${familyId}/members/${removing.userId}`);
            await refreshFamily(familyId!);
            setRemoving(undefined);
          }}
          onClose={() => setRemoving(undefined)}
        >
          <p>{t("care.removeConfirm", { name: removing.label ?? removing.displayName })}</p>
        </ConfirmSheet>
      )}
    </div>
  );
}
