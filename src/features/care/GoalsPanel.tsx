// A child's goals with their exercises (docs/spec/16): for the parents, and for a specialist
// within what they may read. Nothing here turns red: a goal not worked on is not a failure.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  GOAL_DISCIPLINES,
  type CarePlan,
  type Goal,
  type PlanExercise,
} from "../../../shared/care.ts";
import type { Child } from "../../../shared/api.ts";
import {
  canCreateGoal,
  canEditGoal,
  canShareExercise,
  type Member,
} from "../../../shared/policy.ts";
import { ExerciseSheet } from "./ExerciseSheet";
import { GoalSheet } from "./GoalSheet";
import { freqLine, timeLine } from "./goalText";
import "./care.css";

type Open = { goal: Goal | "new" } | { exercise: PlanExercise | "new"; goal: Goal };

export function GoalsPanel({
  familyId,
  child,
  plan,
  member,
  userId,
  timezone,
}: {
  familyId: string;
  child: Child;
  plan: CarePlan;
  member: Member;
  userId: string;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<Open>();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const goals = plan.goals.filter((g) => g.childId === child.id);
  // the fields this person may write goals in
  const disciplines = GOAL_DISCIPLINES.filter((d) => canCreateGoal(member, child.id, d, today));
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  const mayShare = canShareExercise(member);

  return (
    <section className="stack" aria-label={t("care.goals")}>
      <h2>{t("care.goals")}</h2>
      {goals.length === 0 && <p className="meta">{t("care.goalNone")}</p>}
      <ul className="list">
        {goals.map((g) => {
          const exercises = plan.exercises.filter((e) => e.goalId === g.id);
          const mayEdit = canEditGoal(member, userId, g, today);
          return (
            <li key={g.id}>
              <article className="card care__card" style={{ width: "100%" }}>
                <div>
                  <strong>{g.title}</strong>
                  <br />
                  <span className="meta">
                    {t(`care.disciplines.${g.discipline}`)} ·{" "}
                    <span className="care__badge">{t(`care.status.${g.status}`)}</span>
                  </span>
                </div>
                {g.description && <p className="care__sub">{g.description}</p>}
                {(g.baseline || g.target) && (
                  <p className="meta care__sub">
                    {g.baseline && `${t("care.baseline")}: ${g.baseline}`}
                    {g.baseline && g.target && " · "}
                    {g.target && `${t("care.target")}: ${g.target}`}
                  </p>
                )}
                {g.reviewOn && (
                  <p className="meta care__sub">
                    {t("care.reviewOnLine", {
                      date: date.format(new Date(`${g.reviewOn}T12:00:00Z`)),
                    })}
                  </p>
                )}
                {exercises.length > 0 && (
                  <ul className="care__exercises" aria-label={t("care.exercises")}>
                    {exercises.map((e) => (
                      <li key={e.id}>
                        <span>
                          {e.title}
                          <span className="meta">
                            {" "}
                            · {freqLine(t, e)}
                            {timeLine(t, e) && ` · ${timeLine(t, e)}`}
                            {e.status !== "active" && ` · ${t(`care.exStatus.${e.status}`)}`}
                            {e.visibleTo &&
                              e.visibleTo.length > 0 &&
                              ` · ${e.visibleTo.map((r) => t(`care.share.${r}`)).join(", ")}`}
                          </span>
                        </span>
                        {mayEdit && (
                          <button
                            type="button"
                            className="btn btn--text"
                            onClick={() => setOpen({ exercise: e, goal: g })}
                          >
                            {t("care.edit")}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {mayEdit && (
                  <div className="care__actions">
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => setOpen({ exercise: "new", goal: g })}
                    >
                      {t("care.newExercise")}
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => setOpen({ goal: g })}
                    >
                      {t("care.editGoal")}
                    </button>
                  </div>
                )}
              </article>
            </li>
          );
        })}
      </ul>
      {disciplines.length > 0 && (
        <button type="button" className="btn" onClick={() => setOpen({ goal: "new" })}>
          {t("care.newGoal")}
        </button>
      )}
      {open && "exercise" in open ? (
        <ExerciseSheet
          key={open.exercise === "new" ? "new" : open.exercise.id}
          familyId={familyId}
          goalId={open.goal.id}
          exercise={open.exercise === "new" ? undefined : open.exercise}
          mayShare={mayShare}
          onClose={() => setOpen(undefined)}
        />
      ) : open ? (
        <GoalSheet
          key={open.goal === "new" ? "new" : open.goal.id}
          familyId={familyId}
          childId={child.id}
          goal={open.goal === "new" ? undefined : open.goal}
          disciplines={disciplines}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </section>
  );
}
