import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { canAddChild, type InvitableRole } from "../../../shared/policy.ts";
import { Avatar, Initial } from "../../components/Avatar";
import { ageOf } from "../../lib/age";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { queryClient, refreshFamily, useArchived, useInvites } from "../../lib/queries";
import { useNow } from "../../lib/useNow";
import { ExportSheet } from "../export/ExportSheet";
import { InviteSheet } from "./InviteSheet";
import { useFamilyData } from "./useFamilyData";

export function FamilyScreen({ inviting = false }: { inviting?: boolean }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const invitingAs = (useLocation().state as { role?: InvitableRole } | null)?.role;
  const [exporting, setExporting] = useState(false);
  const now = useNow();
  const { me, family, children, members, self, may } = useFamilyData();
  const familyId = family.data?.id;
  const invites = useInvites(familyId, may("invite"));
  const archived = useArchived(familyId, may("manageChildren"));

  const revoke = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/families/${familyId}/invites/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["family", familyId, "invites"] }),
  });
  const restore = useMutation({
    mutationFn: (id: string) =>
      api("PATCH", `/api/families/${familyId}/children/${id}`, { archived: false }),
    onSettled: () => refreshFamily(familyId!),
  });

  if (family.isError || children.isError) {
    return (
      <LoadError
        retry={() => {
          void family.refetch();
          void children.refetch();
        }}
      />
    );
  }
  if (!family.data || !children.data) return <Loading />;

  const date = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "numeric",
    timeZone: family.data.timezone,
  });
  const childCard = (c: (typeof children.data)[number]) => {
    const age = ageOf(c, now);
    return (
      <>
        <Avatar child={c} familyId={family.data!.id} />
        <span>
          {c.name}
          {age !== null && <span className="meta"> {t("app.ageYears", { count: age })}</span>}
        </span>
      </>
    );
  };

  return (
    <div className="page">
      <h1>{t("family.title")}</h1>
      <p className="muted">{family.data.name}</p>

      <section className="stack" aria-label={t("family.children")}>
        <h2>{t("family.children")}</h2>
        <ul className="list">
          {children.data.map((c) => (
            <li key={c.id}>
              {may("manageChildren") ? (
                <Link className="card card--link" to={`/family/children/${c.id}`}>
                  {childCard(c)}
                </Link>
              ) : (
                <span className="card card--link">{childCard(c)}</span>
              )}
            </li>
          ))}
        </ul>
        {self && canAddChild(self) && (
          <Link className="btn btn--secondary" to="/family/children/new">
            {t("family.addChild")}
          </Link>
        )}
        {!!archived.data?.length && (
          <>
            <h3>{t("family.archived")}</h3>
            <ul className="list">
              {archived.data.map((c) => (
                <li key={c.id} className="card">
                  <span>{c.name}</span>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={restore.isPending}
                    onClick={() => restore.mutate(c.id)}
                  >
                    {t("family.restore")}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {members.data && (
        <section className="stack" aria-label={t("family.members")}>
          <h2>{t("family.members")}</h2>
          <ul className="list">
            {members.data
              // specialists are on the care team page
              .filter((m) => m.role !== "specialist")
              .map((m) => (
                <li key={m.userId}>
                  <Link className="card card--link" to={`/family/members/${m.userId}`}>
                    <Initial name={m.label ?? m.displayName} color={m.color} />
                    <span>
                      {m.label ?? m.displayName}
                      {m.userId === me?.user.id && ` (${t("family.you")})`}
                      <br />
                      <span className="meta">
                        {t(`family.roles.${m.role}`)}
                        {m.historyDays !== null &&
                          ` · ${t("family.seesDays", { count: m.historyDays })}`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      )}

      {may("invite") && (
        <>
          <section className="stack" aria-label={t("family.pendingInvites")}>
            <h2>{t("family.pendingInvites")}</h2>
            {invites.data?.length === 0 && <p className="meta">{t("family.noPending")}</p>}
            <ul className="list">
              {invites.data?.map((inv) => (
                <li key={inv.id} className="card">
                  <span>
                    {inv.label ?? t(`family.roles.${inv.role}`)}
                    <br />
                    <span className="meta">
                      {t("family.expiresOn", { date: date.format(new Date(inv.expiresAt)) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn--destructive"
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate(inv.id)}
                  >
                    {t("family.revoke")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <Link className="btn" to="/family/invite">
            {t("family.invite")}
          </Link>
          {inviting && (
            <InviteSheet
              familyId={family.data.id}
              childList={children.data}
              limited={family.data.childIds !== null}
              initialRole={invitingAs}
              onClose={() => void navigate("/family", { replace: true })}
            />
          )}
        </>
      )}

      {may("viewCare") && (
        <Link className="card card--link" to="/family/care">
          {t("care.careTeam")}
        </Link>
      )}
      {may("manageTrackers") && (
        <Link className="card card--link" to="/family/trackers">
          {t("custom.title")}
        </Link>
      )}
      <Link className="card card--link" to="/family/settings">
        {t("family.settings")}
      </Link>
      <Link className="card card--link" to="/me">
        {t("me.title")}
      </Link>

      {may("export") && (
        <button type="button" className="btn btn--secondary" onClick={() => setExporting(true)}>
          {t("export.title")}
        </button>
      )}
      {exporting && (
        <ExportSheet
          family={family.data}
          childList={children.data}
          members={members.data ?? []}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}
