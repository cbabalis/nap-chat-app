// Write or change a goal (docs/spec/16). The server decides who may; this only hides what it
// would refuse.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  GOAL_DISCIPLINES,
  GOAL_STATUSES,
  MEASURES,
  type Goal,
  type GoalDiscipline,
  type Measure,
} from "../../../shared/care.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";

export function GoalSheet({
  familyId,
  childId,
  goal,
  disciplines,
  onClose,
}: {
  familyId: string;
  childId: string;
  /** Present when changing one. */
  goal?: Goal;
  /** The fields this person may write goals in. */
  disciplines: readonly GoalDiscipline[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [discipline, setDiscipline] = useState<GoalDiscipline>(
    goal?.discipline ?? disciplines[0] ?? "other",
  );
  const [title, setTitle] = useState(goal?.title ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [measure, setMeasure] = useState<Measure>(goal?.measure ?? "help_level");
  const [baseline, setBaseline] = useState(goal?.baseline ?? "");
  const [target, setTarget] = useState(goal?.target ?? "");
  const [reviewOn, setReviewOn] = useState(goal?.reviewOn ?? "");
  const [status, setStatus] = useState(goal?.status ?? "active");
  const save = useMutation({
    mutationFn: () => {
      const fields = {
        title: title.trim(),
        description: description.trim() || null,
        measure,
        baseline: baseline.trim() || null,
        target: target.trim() || null,
        reviewOn: reviewOn || null,
      };
      return goal
        ? api("PATCH", `/api/families/${familyId}/goals/${goal.id}`, { ...fields, status })
        : api("POST", `/api/families/${familyId}/goals`, { childId, discipline, ...fields });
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

  return (
    <Sheet title={t(goal ? "care.editGoal" : "care.newGoal")} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {!goal && disciplines.length > 1 && (
          <Chips<GoalDiscipline>
            legend={t("care.discipline")}
            value={discipline}
            onChange={setDiscipline}
            options={GOAL_DISCIPLINES.filter((d) => disciplines.includes(d)).map((d) => ({
              value: d,
              label: t(`care.disciplines.${d}`),
            }))}
          />
        )}
        <label className="field">
          {t("care.goalTitle")}
          <input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          {t("care.goalDescription")}
          <textarea
            rows={3}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <Chips<Measure>
          legend={t("care.measure")}
          value={measure}
          onChange={setMeasure}
          options={MEASURES.map((m) => ({ value: m, label: t(`care.measures.${m}`) }))}
        />
        <label className="field">
          {t("care.baseline")}
          <input maxLength={200} value={baseline} onChange={(e) => setBaseline(e.target.value)} />
        </label>
        <label className="field">
          {t("care.target")}
          <input maxLength={200} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label className="field">
          {t("care.reviewOn")}
          <input type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />
        </label>
        {goal && (
          <Chips<Goal["status"]>
            legend={t("care.statusLegend")}
            value={status}
            onChange={setStatus}
            options={GOAL_STATUSES.map((s) => ({ value: s, label: t(`care.status.${s}`) }))}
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
