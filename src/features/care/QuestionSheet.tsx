// A parent's line for the specialist's next visit (docs/spec/16). Not a chat: one question, no
// replies; it is answered by the next session note.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { CareMember } from "../../../shared/api.ts";
import { SESSION_LIMITS } from "../../../shared/sessions.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";

export function QuestionSheet({
  familyId,
  childId,
  team,
  onClose,
}: {
  familyId: string;
  childId: string;
  /** The specialists who can read it. */
  team: CareMember[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [who, setWho] = useState(team[0]?.userId ?? "");
  const [text, setText] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api("POST", `/api/families/${familyId}/care-questions`, {
        childId,
        specialistId: who,
        text: text.trim(),
      }),
    onSuccess: async () => {
      await refreshFamily(familyId);
      onClose();
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <Sheet title={t("care.askTitle")} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {team.length > 1 && (
          <Chips<string>
            legend={t("care.askTo")}
            value={who}
            onChange={setWho}
            options={team.map((m) => ({ value: m.userId, label: m.displayName }))}
          />
        )}
        <label className="field">
          {t("care.askText")}
          <textarea
            rows={3}
            required
            maxLength={SESSION_LIMITS.question}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <p className="meta">{t("care.askNote")}</p>
        {save.isError && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
        <button className="btn" disabled={save.isPending || !who || text.trim() === ""}>
          {t("care.askSend")}
        </button>
      </form>
    </Sheet>
  );
}
