// A specialist's note after a visit (docs/spec/16): what was worked on, how it went, what to do
// at home. The server decides which goals may be named.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Goal } from "../../../shared/care.ts";
import { SESSION_LIMITS, type CareSession } from "../../../shared/sessions.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";

type Progress = Record<string, { line: string; help?: number }>;

export function SessionSheet({
  familyId,
  childId,
  goals,
  session,
  today,
  onClose,
}: {
  familyId: string;
  childId: string;
  /** The goals they may name: their own for this child. */
  goals: Goal[];
  /** Present when changing one. */
  session?: CareSession;
  today: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [sessionOn, setSessionOn] = useState(session?.sessionOn ?? today);
  const [attended, setAttended] = useState(session?.attended ?? true);
  const [worked, setWorked] = useState<string[]>(session?.workedOn ?? []);
  const [progress, setProgress] = useState<Progress>(session?.progress ?? {});
  const [forHome, setForHome] = useState(session?.forHome ?? "");
  const [next, setNext] = useState(session?.nextSessionOn ?? "");
  const save = useMutation({
    mutationFn: () => {
      const named: Progress = {};
      for (const id of worked) {
        const p = progress[id];
        if (p && p.line.trim()) named[id] = { ...p, line: p.line.trim() };
      }
      const fields = {
        sessionOn,
        attended,
        workedOn: attended ? worked : [],
        progress: attended ? named : {},
        forHome: forHome.trim() || null,
        nextSessionOn: next || null,
      };
      return session
        ? api("PATCH", `/api/families/${familyId}/care-sessions/${session.id}`, fields)
        : api("POST", `/api/families/${familyId}/care-sessions`, { childId, ...fields });
    },
    onSuccess: async () => {
      await refreshFamily(familyId);
      onClose();
    },
  });
  const toggle = (id: string) =>
    setWorked((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  const setLine = (id: string, patch: Partial<Progress[string]>) =>
    setProgress((p) => ({ ...p, [id]: { ...p[id], line: p[id]?.line ?? "", ...patch } }));

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Sheet title={t(session ? "care.editSession" : "care.newSession")} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t("care.sessionDate")}
          <input
            type="date"
            required
            max={today}
            value={sessionOn}
            onChange={(e) => setSessionOn(e.target.value)}
          />
        </label>
        <Chips<"yes" | "no">
          legend={t("care.attended")}
          value={attended ? "yes" : "no"}
          onChange={(v) => setAttended(v === "yes")}
          options={[
            { value: "yes", label: t("care.attendedYes") },
            { value: "no", label: t("care.attendedNo") },
          ]}
        />
        {attended && goals.length > 0 && (
          <fieldset className="chips">
            <legend>{t("care.workedOn")}</legend>
            {goals.map((g) => (
              <label key={g.id} className="chip">
                <input
                  type="checkbox"
                  checked={worked.includes(g.id)}
                  onChange={() => toggle(g.id)}
                />
                {g.title}
              </label>
            ))}
          </fieldset>
        )}
        {attended &&
          goals
            .filter((g) => worked.includes(g.id))
            .map((g) => (
              <div key={g.id} className="stack care__progress">
                <label className="field">
                  {t("care.progressFor", { goal: g.title })}
                  <input
                    maxLength={SESSION_LIMITS.progress}
                    value={progress[g.id]?.line ?? ""}
                    onChange={(e) => setLine(g.id, { line: e.target.value })}
                  />
                </label>
                <Chips<string>
                  legend={t("care.helpNow")}
                  value={progress[g.id]?.help === undefined ? "" : String(progress[g.id]!.help)}
                  onChange={(v) => setLine(g.id, { help: Number(v) })}
                  options={[0, 1, 2, 3, 4].map((n) => ({
                    value: String(n),
                    label: t(`care.help.${n}`),
                  }))}
                />
              </div>
            ))}
        <label className="field">
          {t("care.forHome")}
          <textarea
            rows={4}
            maxLength={SESSION_LIMITS.forHome}
            value={forHome}
            onChange={(e) => setForHome(e.target.value)}
          />
        </label>
        <label className="field">
          {t("care.nextSession")}
          <input
            type="date"
            min={sessionOn}
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        {save.isError && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
        <button className="btn" disabled={save.isPending}>
          {t("app.save")}
        </button>
      </form>
    </Sheet>
  );
}
