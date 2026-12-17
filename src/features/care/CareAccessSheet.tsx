// Edit what one specialist may see. Giving more than before asks for the agreement again.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { CareMember, Child } from "../../../shared/api.ts";
import type { UpdateMember } from "../../../shared/schemas.ts";
import { widening, type SpecialistGrant } from "../../../shared/specialist.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";
import { CareConsent } from "./CareConsent";
import { SpecialistEditor } from "./SpecialistEditor";

export function CareAccessSheet({
  familyId,
  member,
  childList,
  today,
  onClose,
}: {
  familyId: string;
  member: CareMember;
  /** The children the editor can see. */
  childList: Child[];
  today: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [grant, setGrant] = useState<SpecialistGrant>(member.grant);
  const [label, setLabel] = useState(member.label ?? "");
  const [childIds, setChildIds] = useState(member.childIds ?? []);
  const [consent, setConsent] = useState(false);
  const wider = widening({ grant: member.grant, childIds: member.childIds }, { grant, childIds });
  const save = useMutation({
    mutationFn: () =>
      api("PATCH", `/api/families/${familyId}/members/${member.userId}`, {
        role: "specialist",
        label: label.trim() || null,
        childIds,
        historyDays: null,
        grant: { ...grant, title: grant.title.trim() },
        ...(wider.length > 0 ? { consent: true } : {}),
      } satisfies UpdateMember),
    onSuccess: async () => {
      await refreshFamily(familyId);
      onClose();
    },
  });
  const name = label.trim() || member.displayName;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Sheet title={t("care.editAccess")} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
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
        <SpecialistEditor value={grant} onChange={setGrant} today={today} />
        <CareConsent
          grant={grant}
          childNames={childList.filter((c) => childIds.includes(c.id)).map((c) => c.name)}
          who={name}
          checked={wider.length === 0 || consent}
          onChange={setConsent}
          widened={wider}
        />
        {save.isError && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
        <button
          className="btn"
          disabled={
            save.isPending ||
            childIds.length === 0 ||
            grant.title.trim() === "" ||
            (wider.length > 0 && !consent)
          }
        >
          {t("app.save")}
        </button>
      </form>
    </Sheet>
  );
}
