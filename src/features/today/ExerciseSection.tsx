// "Ασκήσεις" on Today (docs/spec/16): the home exercises that are on, as tiles. A tap says it was
// done; holding opens the details. What was done enough for now folds away; nothing turns red.
import { useTranslation } from "react-i18next";
import type { PlanExercise, Progress } from "../../../shared/care.ts";
import { Tile, type TileModel } from "../../components/Tile";
import { timeLine } from "../care/goalText";

export interface ExerciseRow {
  exercise: PlanExercise;
  progress: Progress;
}

export function ExerciseSection({
  rows,
  onTap,
  onHold,
  onInfo,
}: {
  rows: ExerciseRow[];
  onTap: (e: PlanExercise) => void;
  onHold: (e: PlanExercise) => void;
  onInfo: (e: PlanExercise) => void;
}) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;

  const tileOf = ({ exercise: e, progress: p }: ExerciseRow): TileModel => ({
    id: `exercise:${e.id}`,
    label: e.title,
    subtitle: [t(`care.progress.${p.per}`, { done: p.done, plan: p.plan }), timeLine(t, e)]
      .filter(Boolean)
      .join(" · "),
    icon: "heart",
    color: "var(--t-activity)",
    state: p.met ? "done" : "default",
    stateLabel: p.met ? t("today.state.done") : "",
  });
  const card = (row: ExerciseRow) => (
    <div key={row.exercise.id} className="exercise">
      <Tile
        tile={tileOf(row)}
        onTap={() => onTap(row.exercise)}
        onHold={() => onHold(row.exercise)}
      />
      {row.exercise.instructions && (
        <button
          type="button"
          className="btn btn--text exercise__info"
          aria-label={`${t("care.seeInstructions")}: ${row.exercise.title}`}
          onClick={() => onInfo(row.exercise)}
        >
          {t("care.seeInstructions")}
        </button>
      )}
    </div>
  );
  const due = rows.filter((r) => !r.progress.met);
  const done = rows.filter((r) => r.progress.met);

  return (
    <section className="today__section" aria-label={t("care.exercises")}>
      <h2>{t("care.exercises")}</h2>
      {due.length > 0 && <div className="tiles">{due.map(card)}</div>}
      {done.length > 0 && (
        <details className="exercise__done">
          <summary>{t("care.doneSection", { count: done.length })}</summary>
          <div className="tiles">{done.map(card)}</div>
        </details>
      )}
    </section>
  );
}
