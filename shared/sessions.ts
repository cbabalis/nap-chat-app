// Session notes and the parents' questions (docs/spec/16, M17). A note is what a specialist writes
// after a visit: what was worked on, how it went, what to do at home. A question is a parent's
// line for the next one; it is deliberately not a chat.
import { z } from "zod";
import { DISCIPLINES } from "./specialist.ts";

export const SESSION_LIMITS = { progress: 200, forHome: 1000, question: 300, goals: 10 } as const;

const day = z.iso.date();
const line = z.string().trim().min(1).max(SESSION_LIMITS.progress);

const progressSchema = z.record(
  z.uuid(),
  z.strictObject({
    line,
    /** The specialist's estimate of the help level now, on the 0–4 scale. */
    help: z.int().min(0).max(4).optional(),
  }),
);

export const sessionInputSchema = z
  .strictObject({
    childId: z.uuid(),
    sessionOn: day,
    attended: z.boolean(),
    workedOn: z.array(z.uuid()).max(SESSION_LIMITS.goals),
    progress: progressSchema,
    forHome: z.string().trim().max(SESSION_LIMITS.forHome).nullable(),
    nextSessionOn: day.nullable(),
  })
  .superRefine((s, ctx) => {
    if (new Set(s.workedOn).size !== s.workedOn.length)
      ctx.addIssue({ code: "custom", path: ["workedOn"] });
    if (Object.keys(s.progress).some((id) => !s.workedOn.includes(id)))
      ctx.addIssue({ code: "custom", path: ["progress"] });
    if (s.nextSessionOn && s.nextSessionOn <= s.sessionOn)
      ctx.addIssue({ code: "custom", path: ["nextSessionOn"] });
  });
export type SessionInput = z.infer<typeof sessionInputSchema>;

/** The child never changes after the note is made. */
export const sessionUpdateSchema = z
  .strictObject({
    sessionOn: day,
    attended: z.boolean(),
    workedOn: z.array(z.uuid()).max(SESSION_LIMITS.goals),
    progress: progressSchema,
    forHome: z.string().trim().max(SESSION_LIMITS.forHome).nullable(),
    nextSessionOn: day.nullable(),
  })
  .superRefine((s, ctx) => {
    if (new Set(s.workedOn).size !== s.workedOn.length)
      ctx.addIssue({ code: "custom", path: ["workedOn"] });
    if (Object.keys(s.progress).some((id) => !s.workedOn.includes(id)))
      ctx.addIssue({ code: "custom", path: ["progress"] });
    if (s.nextSessionOn && s.nextSessionOn <= s.sessionOn)
      ctx.addIssue({ code: "custom", path: ["nextSessionOn"] });
  });
export type SessionUpdate = z.infer<typeof sessionUpdateSchema>;

export const questionInputSchema = z.strictObject({
  childId: z.uuid(),
  specialistId: z.uuid(),
  text: z.string().trim().min(1).max(SESSION_LIMITS.question),
});
export type QuestionInput = z.infer<typeof questionInputSchema>;

export interface CareSession {
  id: string;
  childId: string;
  specialistId: string | null;
  /** Their name today; null once they have left the family. */
  specialistName: string | null;
  discipline: (typeof DISCIPLINES)[number];
  sessionOn: string;
  attended: boolean;
  workedOn: string[];
  progress: Record<string, { line: string; help?: number }>;
  forHome: string | null;
  nextSessionOn: string | null;
}

export interface CareQuestion {
  id: string;
  childId: string;
  specialistId: string;
  askedBy: string | null;
  text: string;
  /** The note that answered it, once the next one was written. */
  answeredIn: string | null;
  createdAt: string;
}

export interface CareNotes {
  sessions: CareSession[];
  questions: CareQuestion[];
}
