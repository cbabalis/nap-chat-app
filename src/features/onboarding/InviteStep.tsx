import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { InvitableRole } from "../../../shared/policy.ts";
import { Loading } from "../../components/Status";
import { useChildren, useMe } from "../../lib/queries";
import { InviteShare } from "../family/InviteShare";
import { useCreateInvite } from "../family/useCreateInvite";

export function InviteStep() {
  const { t } = useTranslation();
  const familyId = useMe().data?.lastFamilyId;
  const child = useChildren(familyId).data?.[0];
  const create = useCreateInvite(familyId ?? "");
  const [role, setRole] = useState<InvitableRole>("parent");

  if (!child) return <Loading />;

  function invite(next: InvitableRole) {
    setRole(next);
    create.mutate({
      role: next,
      label: null,
      childIds: null,
      historyDays: next === "grandparent" ? 7 : null,
      expiresInHours: 168,
    });
  }

  return (
    <div className="page">
      <p className="meta">{t("onboarding.step", { n: 3 })}</p>
      <h1>{t("onboarding.inviteTitle", { name: child.name })}</h1>
      <div className="row">
        {(["parent", "grandparent"] as const).map((r) => (
          <button
            key={r}
            type="button"
            className="btn btn--secondary"
            disabled={create.isPending}
            onClick={() => invite(r)}
          >
            {t(`family.roles.${r}`)}
          </button>
        ))}
      </div>
      {create.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
      {create.data && (
        <InviteShare
          key={create.data.id}
          url={create.data.url}
          role={role}
          childName={child.name}
        />
      )}
      <Link className="btn" to="/" replace>
        {t(create.data ? "onboarding.finish" : "app.later")}
      </Link>
    </div>
  );
}
