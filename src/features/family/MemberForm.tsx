// Role, label, children and history window of one member; a teacher's grant (docs/spec/09).
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Child, MemberDetail } from "../../../shared/api.ts";
import { defaultGrant, grantReady, type TeacherGrant } from "../../../shared/grant.ts";
import { HISTORY_DAYS } from "../../../shared/invites.ts";
import type { UpdateMember } from "../../../shared/schemas.ts";
import { Chips } from "../../components/Chips";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";
import { mealSlots } from "../today/tiles";
import { GrantEditor } from "./GrantEditor";

type History = "7" | "30" | "all";

export function MemberForm({
  familyId,
  member,
  childList,
  limited,
}: {
  familyId: string;
  member: MemberDetail;
  childList: Child[];
  /** True when I do not see every child, so "all" is not mine to give. */
  limited: boolean;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<UpdateMember["role"]>(
    member.role === "owner" ? "parent" : member.role,
  );
  const [label, setLabel] = useState(member.label ?? "");
  const [childIds, setChildIds] = useState(member.childIds ?? childList.map((c) => c.id));
  const [history, setHistory] = useState<History>(
    member.historyDays ? (String(member.historyDays) as History) : "all",
  );
  const [grant, setGrant] = useState<TeacherGrant>(
    () =>
      member.grant ??
      defaultGrant(childList[0]?.school ?? null, new Date().toLocaleDateString("sv-SE")),
  );
  const teacher = role === "teacher";
  const chosen = childList.filter((c) => childIds.includes(c.id));
  const slots = [...new Map(chosen.flatMap(mealSlots).map((s) => [s.key, s] as const)).values()];
  const save = useMutation({
    mutationFn: () =>
      api("PATCH", `/api/families/${familyId}/members/${member.userId}`, {
        role,
        label: label.trim() || null,
        // a teacher always sees named children
        childIds: !teacher && !limited && childIds.length === childList.length ? null : childIds,
        historyDays:
          role !== "grandparent" || history === "all"
            ? null
            : (Number(history) as (typeof HISTORY_DAYS)[number]),
        grant: teacher ? grant : null,
      } satisfies UpdateMember),
    onSuccess: () => refreshFamily(familyId),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Chips
        legend={t("family.role")}
        value={role}
        onChange={setRole}
        options={(["parent", "grandparent", "teacher"] as const).map((v) => ({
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
      {save.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
      {save.isSuccess && <p role="status">{t("app.saved")}</p>}
      <button
        className="btn"
        disabled={childIds.length === 0 || save.isPending || (teacher && !grantReady(grant))}
      >
        {t("app.save")}
      </button>
    </form>
  );
}
