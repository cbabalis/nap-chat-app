import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Child } from "../../../shared/api.ts";
import type { InvitableRole } from "../../../shared/policy.ts";
import { defaultGrant, grantReady, type TeacherGrant } from "../../../shared/grant.ts";
import { HISTORY_DAYS, INVITE_EXPIRY_HOURS } from "../../../shared/invites.ts";
import { defaultSpecialistGrant, type SpecialistGrant } from "../../../shared/specialist.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { CareConsent } from "../care/CareConsent";
import { SpecialistEditor } from "../care/SpecialistEditor";
import { mealSlots } from "../today/tiles";
import { GrantEditor } from "./GrantEditor";
import { InviteShare } from "./InviteShare";
import { useCreateInvite } from "./useCreateInvite";

type History = "7" | "30" | "all";
type Expiry = "24" | "168" | "720";

export function InviteSheet({
  familyId,
  childList,
  limited,
  initialRole = "parent",
  onClose,
}: {
  familyId: string;
  /** The children the inviter can see. */
  childList: Child[];
  /** True when the inviter does not see every child, so "all" is not theirs to give. */
  limited: boolean;
  /** Which role the sheet opens on, e.g. from the care team screen. */
  initialRole?: InvitableRole;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<InvitableRole>(initialRole);
  const [label, setLabel] = useState("");
  const [childIds, setChildIds] = useState(() => childList.map((c) => c.id));
  const [history, setHistory] = useState<History>("7");
  const [expiry, setExpiry] = useState<Expiry>("168");
  // From the first child's school days and hours (docs/spec/09).
  const [grant, setGrant] = useState<TeacherGrant>(() =>
    defaultGrant(childList[0]?.school ?? null, new Date().toLocaleDateString("sv-SE")),
  );
  const today = new Date().toLocaleDateString("sv-SE");
  // A specialist's access, and the parent's agreement to it (docs/spec/16, SEC-45).
  const [care, setCare] = useState<SpecialistGrant>(() => defaultSpecialistGrant("speech", today));
  const [consent, setConsent] = useState(false);
  const create = useCreateInvite(familyId);
  const teacher = role === "teacher";
  const specialist = role === "specialist";
  const chosen = childList.filter((c) => childIds.includes(c.id));
  const slots = [...new Map(chosen.flatMap(mealSlots).map((s) => [s.key, s] as const)).values()];

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({
      role,
      label: label.trim() || null,
      // a teacher or specialist always sees named children, never "all, including future ones"
      childIds:
        !teacher && !specialist && !limited && childIds.length === childList.length
          ? null
          : childIds,
      historyDays:
        role !== "grandparent" || history === "all"
          ? null
          : (Number(history) as (typeof HISTORY_DAYS)[number]),
      expiresInHours: Number(expiry) as (typeof INVITE_EXPIRY_HOURS)[number],
      ...(teacher ? { grant } : {}),
      ...(specialist ? { grant: { ...care, title: care.title.trim() }, consent: true } : {}),
    });
  }

  return (
    <Sheet title={t("family.invite")} onClose={onClose}>
      {create.data ? (
        <InviteShare
          url={create.data.url}
          role={role}
          childName={childList
            .filter((c) => childIds.includes(c.id))
            .map((c) => c.name)
            .join(", ")}
        />
      ) : (
        <form className="stack" onSubmit={submit}>
          <Chips<InvitableRole>
            legend={t("family.role")}
            value={role}
            onChange={setRole}
            options={(["parent", "grandparent", "teacher", "specialist"] as const).map((v) => ({
              value: v,
              label: t(`family.roles.${v}`),
            }))}
          />
          <label className="field">
            {t("family.label")}
            <input maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          {childList.length > 1 && (
            <Chips
              legend={t("family.children")}
              value={childIds}
              onChange={(id) =>
                setChildIds(
                  childIds.includes(id) ? childIds.filter((x) => x !== id) : [...childIds, id],
                )
              }
              options={childList.map((c) => ({ value: c.id, label: c.name }))}
            />
          )}
          {role === "grandparent" && (
            <Chips<History>
              legend={t("family.history")}
              value={history}
              onChange={setHistory}
              options={[
                { value: "7", label: t("family.days", { count: 7 }) },
                { value: "30", label: t("family.days", { count: 30 }) },
                { value: "all", label: t("family.allDays") },
              ]}
            />
          )}
          {teacher && <GrantEditor value={grant} onChange={setGrant} slots={slots} />}
          {specialist && (
            <>
              <SpecialistEditor value={care} onChange={setCare} today={today} fresh />
              <CareConsent
                grant={care}
                childNames={chosen.map((c) => c.name)}
                who={label.trim() || care.title.trim() || t("care.role")}
                checked={consent}
                onChange={setConsent}
              />
            </>
          )}
          <Chips<Expiry>
            legend={t("family.expiry")}
            value={expiry}
            onChange={setExpiry}
            options={[
              { value: "24", label: t("family.hours24") },
              { value: "168", label: t("family.days", { count: 7 }) },
              { value: "720", label: t("family.days", { count: 30 }) },
            ]}
          />
          {create.isError && (
            <p className="error" role="alert">
              {t("app.error")}
            </p>
          )}
          <button
            className="btn"
            disabled={
              childIds.length === 0 ||
              create.isPending ||
              (teacher && !grantReady(grant)) ||
              (specialist && (!consent || care.title.trim() === ""))
            }
          >
            {t("family.createLink")}
          </button>
        </form>
      )}
    </Sheet>
  );
}
