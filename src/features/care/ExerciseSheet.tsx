// Write or change a home exercise (docs/spec/16). Only a parent chooses who else is shown it.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  EXERCISE_STATUSES,
  SHARE_ROLES,
  type PlanExercise,
  type ShareRole,
} from "../../../shared/care.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";

type When = "none" | "morning" | "afternoon" | "evening";
const TIMES = Array.from({ length: 14 }, (_, i) => String(i + 1));

export function ExerciseSheet({
  familyId,
  goalId,
  exercise,
  mayShare,
  onClose,
}: {
  familyId: string;
  goalId: string;
  /** Present when changing one. */
  exercise?: PlanExercise;
  /** A parent: may choose who else sees it. */
  mayShare: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(exercise?.title ?? "");
  const [instructions, setInstructions] = useState(exercise?.instructions ?? "");
  const [times, setTimes] = useState(String(exercise?.freqTimes ?? 3));
  const [per, setPer] = useState<"day" | "week">(exercise?.freqPer ?? "week");
  const [when, setWhen] = useState<When>(
    (exercise?.suggestedTime && !/^\d/.test(exercise.suggestedTime)
      ? exercise.suggestedTime
      : "none") as When,
  );
  const [minutes, setMinutes] = useState(exercise?.durationMin ? String(exercise.durationMin) : "");
  const [countLabel, setCountLabel] = useState(exercise?.countLabel ?? "");
  const [share, setShare] = useState<ShareRole[]>(exercise?.visibleTo ?? []);
  const [status, setStatus] = useState(exercise?.status ?? "active");
  const save = useMutation({
    mutationFn: () => {
      const fields = {
        title: title.trim(),
        instructions: instructions.trim() || null,
        freq: { per, times: Number(times) },
        suggestedTime: when === "none" ? null : when,
        durationMin: minutes ? Number(minutes) : null,
        countLabel: countLabel.trim() || null,
        ...(mayShare ? { visibleTo: share } : {}),
      };
      return exercise
        ? api("PATCH", `/api/families/${familyId}/exercises/${exercise.id}`, { ...fields, status })
        : api("POST", `/api/families/${familyId}/exercises`, { goalId, ...fields });
    },
    onSuccess: async () => {
      await refreshFamily(familyId);
      onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  const toggle = (r: ShareRole) =>
    setShare(share.includes(r) ? share.filter((x) => x !== r) : [...share, r]);

  return (
    <Sheet title={t(exercise ? "care.editExercise" : "care.newExercise")} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t("care.exTitle")}
          <input required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          {t("care.exInstructions")}
          <textarea
            rows={5}
            maxLength={1000}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </label>
        <div className="row">
          <label className="field">
            {t("care.freqTimes")}
            <select value={times} onChange={(e) => setTimes(e.target.value)}>
              {TIMES.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <Chips<"day" | "week">
            legend={t("care.freqPerLegend")}
            value={per}
            onChange={setPer}
            options={(["day", "week"] as const).map((p) => ({
              value: p,
              label: t(`care.freqPer.${p}`),
            }))}
          />
        </div>
        <Chips<When>
          legend={t("care.suggestedTime")}
          value={when}
          onChange={setWhen}
          options={(["none", "morning", "afternoon", "evening"] as const).map((w) => ({
            value: w,
            label: t(`care.when.${w}`),
          }))}
        />
        <label className="field">
          {t("care.duration")}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={120}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <label className="field">
          {t("care.countLabel")}
          <input
            maxLength={20}
            value={countLabel}
            onChange={(e) => setCountLabel(e.target.value)}
          />
        </label>
        {mayShare && (
          <fieldset className="chips">
            <legend>{t("care.shareWith")}</legend>
            {SHARE_ROLES.map((r) => (
              <label key={r} className="chip">
                <input type="checkbox" checked={share.includes(r)} onChange={() => toggle(r)} />
                {t(`care.share.${r}`)}
              </label>
            ))}
            <p className="meta">{t("care.shareNote")}</p>
          </fieldset>
        )}
        {exercise && (
          <Chips<PlanExercise["status"]>
            legend={t("care.statusLegend")}
            value={status}
            onChange={setStatus}
            options={EXERCISE_STATUSES.map((s) => ({
              value: s,
              label: t(`care.exStatus.${s}`),
            }))}
          />
        )}
        {save.isError && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
        <button className="btn" disabled={save.isPending || title.trim() === ""}>
          {t("app.save")}
        </button>
      </form>
    </Sheet>
  );
}
