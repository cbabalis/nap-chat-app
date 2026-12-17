// Σημειώσεις συνεδριών and the parents' questions for one child (docs/spec/16). A specialist
// writes the notes and reads the questions put to them; the parents read every note and ask.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CareMember, Child } from "../../../shared/api.ts";
import type { CarePlan } from "../../../shared/care.ts";
import type { CareNotes, CareSession } from "../../../shared/sessions.ts";
import { QuestionSheet } from "./QuestionSheet";
import { SessionSheet } from "./SessionSheet";

export function NotesPanel({
  familyId,
  child,
  notes,
  plan,
  userId,
  specialist,
  team,
  today,
}: {
  familyId: string;
  child: Child;
  notes: CareNotes;
  plan: CarePlan;
  userId: string;
  /** True for a specialist: they write notes. Parents ask questions. */
  specialist: boolean;
  team: CareMember[];
  today: string;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<CareSession | "new" | "ask">();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeZone: "UTC" });
  const day = (d: string) => date.format(new Date(`${d}T12:00:00Z`));
  const sessions = notes.sessions.filter((s) => s.childId === child.id);
  const questions = notes.questions.filter((q) => q.childId === child.id);
  const open_ = questions.filter((q) => !q.answeredIn);
  const goalTitle = (id: string) => plan.goals.find((g) => g.id === id)?.title;
  const nameOf = (id: string) => team.find((m) => m.userId === id)?.displayName;
  // the goals a note may name: this specialist's readable ones for this child
  const goals = plan.goals.filter((g) => g.childId === child.id && g.status !== "archived");

  return (
    <section className="stack" aria-label={t("care.sessions")}>
      <h2>{t("care.sessions")}</h2>
      {open_.length > 0 && (
        <article className="card care__card" aria-label={t("care.questions")}>
          <strong>{t("care.questions")}</strong>
          <ul className="care__exercises">
            {open_.map((q) => (
              <li key={q.id}>
                <span>
                  {q.text}
                  {!specialist && nameOf(q.specialistId) && (
                    <span className="meta"> · {nameOf(q.specialistId)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="meta care__sub">{t("care.questionsOpen")}</p>
        </article>
      )}
      {sessions.length === 0 && <p className="meta">{t("care.sessionNone")}</p>}
      <ul className="list">
        {sessions.map((s) => (
          <li key={s.id}>
            <article className="card care__card" style={{ width: "100%" }}>
              <div>
                <strong>{day(s.sessionOn)}</strong>
                <span className="meta">
                  {" "}
                  · {t(`care.disciplines.${s.discipline}`)}
                  {s.specialistName && ` · ${s.specialistName}`}
                </span>
              </div>
              {!s.attended && <p className="care__sub">{t("care.sessionCancelled")}</p>}
              {s.workedOn.map((id) => (
                <p key={id} className="care__sub">
                  <strong>{goalTitle(id) ?? t("care.goalGone")}</strong>
                  {s.progress[id] && (
                    <>
                      {" "}
                      — {s.progress[id].line}
                      {s.progress[id].help !== undefined &&
                        ` (${t(`care.help.${s.progress[id].help}`)})`}
                    </>
                  )}
                </p>
              ))}
              {s.forHome && (
                <p className="care__sub">
                  <span className="meta">{t("care.forHome")}: </span>
                  {s.forHome}
                </p>
              )}
              {s.nextSessionOn && (
                <p className="meta care__sub">
                  {t("care.nextSessionLine", { date: day(s.nextSessionOn) })}
                </p>
              )}
              {specialist && s.specialistId === userId && (
                <div className="care__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => setOpen(s)}>
                    {t("care.edit")}
                  </button>
                </div>
              )}
            </article>
          </li>
        ))}
      </ul>
      {specialist ? (
        <button type="button" className="btn" onClick={() => setOpen("new")}>
          {t("care.newSession")}
        </button>
      ) : (
        team.length > 0 && (
          <button type="button" className="btn btn--secondary" onClick={() => setOpen("ask")}>
            {t("care.askTitle")}
          </button>
        )
      )}
      {open === "ask" ? (
        <QuestionSheet
          familyId={familyId}
          childId={child.id}
          team={team}
          onClose={() => setOpen(undefined)}
        />
      ) : open ? (
        <SessionSheet
          key={open === "new" ? "new" : open.id}
          familyId={familyId}
          childId={child.id}
          goals={goals}
          session={open === "new" ? undefined : open}
          today={today}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </section>
  );
}
