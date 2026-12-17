// One member (docs/spec/04): what they see, and what may be done about it.
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { canIssueSigninCode, canManageMember, canTransferTo } from "../../../shared/policy.ts";
import { ConfirmSheet } from "../../components/ConfirmSheet";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { refreshFamily, useMember } from "../../lib/queries";
import { MemberForm } from "./MemberForm";
import { SigninCode } from "./SigninCode";
import { useFamilyData } from "./useFamilyData";

export function MemberScreen() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { userId = "" } = useParams();
  const { family, children, self } = useFamilyData();
  const familyId = family.data?.id;
  const member = useMember(familyId, userId);
  const [confirm, setConfirm] = useState<"remove" | "transfer">();

  if (member.isError) return <LoadError retry={() => void member.refetch()} />;
  if (!member.data || !family.data || !children.data || !self) return <Loading />;

  const m = member.data;
  // A specialist is managed with the care team (docs/spec/16).
  if (m.role === "specialist") return <Navigate to="/family/care" replace />;
  const name = m.label ?? m.displayName;
  const target = { userId: m.userId, role: m.role, childIds: m.childIds, grant: null };
  const manages = canManageMember(self, self.userId, target);
  const full = manages || self.role === "owner" || self.role === "parent";
  const url = `/api/families/${familyId}/members/${m.userId}`;
  const childNames = children.data
    .filter((c) => !m.childIds || m.childIds.includes(c.id))
    .map((c) => c.name)
    .join(", ");

  return (
    <div className="page">
      <h1>{name}</h1>
      <p className="muted">{t(`family.roles.${m.role}`)}</p>
      <dl className="facts">
        {full && (
          <>
            <dt>{t("family.children")}</dt>
            <dd>{childNames}</dd>
            {m.role === "teacher" && m.grant ? (
              <>
                <dt>{t("grant.title")}</dt>
                <dd>
                  {t("school.hours", {
                    from: m.grant.start,
                    to: m.grant.end,
                    days: m.grant.weekdays.map((d) => t(`onboarding.weekdays.${d}`)).join(" "),
                  })}
                  {m.grant.valid_until && ` · ${t("grant.until", { date: m.grant.valid_until })}`}
                </dd>
              </>
            ) : (
              <>
                <dt>{t("family.history")}</dt>
                <dd>
                  {m.historyDays ? t("family.days", { count: m.historyDays }) : t("family.allDays")}
                </dd>
              </>
            )}
            <dt>{t("member.entries")}</dt>
            <dd>{m.entryCount}</dd>
          </>
        )}
        <dt>{t("member.joined")}</dt>
        <dd>
          {new Intl.DateTimeFormat(i18n.language, {
            dateStyle: "medium",
            timeZone: family.data.timezone,
          }).format(new Date(m.joinedAt))}
        </dd>
        {m.invitedBy && (
          <>
            <dt>{t("member.invitedBy")}</dt>
            <dd>{m.invitedBy}</dd>
          </>
        )}
      </dl>

      {manages && (
        <>
          <MemberForm
            key={`${m.userId}:${m.role}`}
            familyId={familyId!}
            member={m}
            childList={children.data}
            limited={family.data.childIds !== null}
          />
          {canIssueSigninCode(self, self.userId, target) && (
            <SigninCode label={t("member.signinCode", { name })} path={`${url}/signin-code`} />
          )}
          {canTransferTo(self, target) && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setConfirm("transfer")}
            >
              {t("family.transferOwnership")}
            </button>
          )}
          <button
            type="button"
            className="btn btn--destructive"
            onClick={() => setConfirm("remove")}
          >
            {t("family.remove")}
          </button>
        </>
      )}

      {confirm === "remove" && (
        <ConfirmSheet
          title={t("family.remove")}
          action={t("member.removeAction")}
          run={async () => {
            await api("DELETE", url);
            await navigate("/family", { replace: true });
            await refreshFamily(familyId!);
          }}
          onClose={() => setConfirm(undefined)}
        >
          <p>{t("family.removeConfirm", { name })}</p>
        </ConfirmSheet>
      )}
      {confirm === "transfer" && (
        <ConfirmSheet
          title={t("family.transferOwnership")}
          action={t("member.transferAction")}
          run={async () => {
            await api("POST", `/api/families/${familyId}/transfer`, { userId: m.userId });
            await refreshFamily(familyId!);
            setConfirm(undefined);
          }}
          onClose={() => setConfirm(undefined)}
        >
          <p>{t("member.transferConfirm", { name })}</p>
        </ConfirmSheet>
      )}
    </div>
  );
}
