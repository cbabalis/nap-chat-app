// M17 (docs/spec/16, SEC-44): observation packs, session notes and the parents' questions.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Goal } from "../shared/care.ts";
import { type CustomTracker } from "../shared/custom.ts";
import type { PullResult, PushEntry, PushResult } from "../shared/entries.ts";
import { formatHlc } from "../shared/hlc.ts";
import { PACK_TRACKERS } from "../shared/packs.ts";
import type { CareNotes, CareQuestion, CareSession } from "../shared/sessions.ts";
import { defaultSpecialistGrant, type SpecialistGrant } from "../shared/specialist.ts";
import type { Child } from "../shared/api.ts";
import { todayIn } from "./access.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, grandparent: Client;
let speech: Client, speech2: Client, ot: Client;
let familyId: string, childA: string;
let speechId: string;

const TZ = "Europe/Athens";
const today = () => todayIn(TZ);
const url = (p: string) => `/api/families/${familyId}/${p}`;
const post = async <T>(c: Client, p: string, b: unknown, status = 201) => {
  const res = await c.post(url(p), b);
  expect(res.status, `${p} ${JSON.stringify(await res.clone().json())}`).toBe(status);
  return (await res.json()) as T;
};
const put = (c: Client, p: string, b: unknown) => c.put(url(p), b);
const grant = (d: "speech" | "ot", over: Partial<SpecialistGrant> = {}) => ({
  ...defaultSpecialistGrant(d, today()),
  title: "Ειδικός",
  see_trackers: [],
  ...over,
});
const customs = async (c: Client) =>
  (await (await c.get(url("custom-trackers"))).json()) as CustomTracker[];
const notes = async (c: Client) => {
  const res = await c.get(url("care-notes"));
  expect(res.status).toBe(200);
  return (await res.json()) as CareNotes;
};
const sessionBody = (over: Record<string, unknown> = {}) => ({
  childId: childA,
  sessionOn: today(),
  attended: true,
  workedOn: [],
  progress: {},
  forHome: "Κάθε βράδυ ένα βιβλίο",
  nextSessionOn: null,
  ...over,
});

function observation(key: string, attrs: Record<string, unknown>): PushEntry {
  const clock = formatHlc({ ms: Date.now() - 1000, counter: 0, device: "dev" });
  const e: PushEntry = {
    id: crypto.randomUUID(),
    child_id: childA,
    tracker_key: key,
    slot_key: null,
    start_at: new Date(Date.now() - 60_000).toISOString(),
    end_at: null,
    attrs,
    place: "home",
    note: null,
    deleted_at: null,
    photo_id: null,
    field_clock: {},
  };
  for (const f of ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"]) {
    e.field_clock[f] = clock;
  }
  for (const k of Object.keys(attrs)) e.field_clock[`attrs.${k}`] = clock;
  return e;
}
const push = async (c: Client, e: PushEntry) => {
  const res = await c.post(url("entries/batch"), { entries: [e] });
  expect(res.status).toBe(200);
  const r = (await res.json()) as PushResult;
  return r.applied.length ? "applied" : r.rejected[0]!.reason;
};
const seen = async (c: Client, key: string) =>
  ((await (await c.get(url("entries"))).json()) as PullResult).entries.filter(
    (e) => e.tracker_key === key,
  );

let speechKeys: Record<string, string>;
let abcKey: string;

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  const [a] = await h.sql`select id from children where family_id = ${familyId}`;
  childA = a!.id as string;
  parent = await h.join((await h.invite(owner, familyId)).token, "Μαρία");
  grandparent = await h.join(
    (await h.invite(owner, familyId, { role: "grandparent", childIds: [childA] })).token,
    "Γιαγιά",
  );
  const spec = async (d: "speech" | "ot", name: string, over: Partial<SpecialistGrant> = {}) =>
    h.join(
      (
        await h.invite(owner, familyId, {
          role: "specialist",
          childIds: [childA],
          grant: grant(d, over),
          consent: true,
        } as never)
      ).token,
      name,
    );
  speech = await spec("speech", "Μαρία Λ.");
  speech2 = await spec("speech", "Νίκη Λ.", { care_team: false });
  ot = await spec("ot", "Ελένη Ε.");
  speechId = (await speech.me()).user.id;
});
afterAll(() => h.drop());

describe("observation packs", () => {
  it("only a parent turns one on, and it brings its trackers", async () => {
    expect((await put(grandparent, "packs/speech", { enabled: true })).status).toBe(403);
    expect((await put(speech, "packs/speech", { enabled: true })).status).toBe(403);
    expect((await put(owner, "packs/other", { enabled: true })).status).toBe(404);
    expect((await put(owner, "packs/speech", { enabled: "yes" })).status).toBe(400);
    expect((await put(parent, "packs/speech", { enabled: true })).status).toBe(200);
    expect((await put(parent, "packs/speech", { enabled: true })).status).toBe(200); // again: once
    expect((await put(parent, "packs/behaviour", { enabled: true })).status).toBe(200);
    const list = (await customs(owner)).filter((t) => t.pack === "speech");
    expect(list.map((t) => t.packKey).sort()).toEqual(
      PACK_TRACKERS.speech.map((t) => t.packKey).sort(),
    );
    speechKeys = Object.fromEntries(list.map((t) => [t.packKey!, t.key]));
    abcKey = (await customs(owner)).find((t) => t.packKey === "abc")!.key;
    // on for the child, too
    const kids = (await (await owner.get(url("children"))).json()) as Child[];
    expect(kids[0]!.trackers.some((t) => t.key === speechKeys.word)).toBe(true);
  });

  it("a pack's trackers are neither edited by hand nor counted against the family's ten", async () => {
    const t = (await customs(owner)).find((x) => x.packKey === "word")!;
    const res = await owner.put(url(`custom-trackers/${t.id}`), {
      label: "Άλλο",
      color: "mood",
      icon: "smile",
      fields: t.fields,
    });
    expect(res.status).toBe(400);
    for (let i = 0; i < 10; i++) {
      await post(owner, "custom-trackers", {
        label: `Δικό ${i}`,
        color: "water",
        icon: "drop",
        fields: [],
      });
    }
  });

  it("who reads the family's trackers: parents all, a specialist their packs, a grandparent no pack", async () => {
    expect((await customs(owner)).some((t) => t.pack)).toBe(true);
    const mine = await customs(speech);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((t) => t.pack === "speech")).toBe(true);
    expect(await customs(ot)).toEqual([]);
    expect((await customs(grandparent)).some((t) => t.pack)).toBe(false);
    const kids = (await (await grandparent.get(url("children"))).json()) as Child[];
    expect(kids[0]!.trackers.some((t) => t.key === speechKeys.word || t.key === abcKey)).toBe(
      false,
    );
  });

  it("parents log observations; the specialist with that pack reads them, no one else does", async () => {
    const word = observation(speechKeys.word!, {});
    word.attrs = { f_word: "μπαλόνι" };
    word.field_clock["attrs.f_word"] = word.field_clock.start_at!;
    expect(await push(parent, word)).toBe("applied");
    const abc = observation(abcKey, {});
    abc.attrs = { f_what: "o_cry" };
    abc.field_clock["attrs.f_what"] = abc.field_clock.start_at!;
    expect(await push(owner, abc)).toBe("applied");

    expect((await seen(parent, speechKeys.word!)).length).toBe(1);
    expect((await seen(speech, speechKeys.word!)).length).toBe(1);
    // the OT was not given the speech pack; the speech therapist not the behaviour pack
    expect(await seen(ot, speechKeys.word!)).toEqual([]);
    expect(await seen(speech, abcKey)).toEqual([]);
    expect(await seen(grandparent, speechKeys.word!)).toEqual([]);
    expect(await seen(grandparent, abcKey)).toEqual([]);
  });

  it("a grandparent or a specialist cannot log one; a field that is not the tracker's is refused", async () => {
    const e = observation(speechKeys.word!, { f_word: "x" });
    expect(await push(grandparent, e)).toBe("forbidden");
    expect(await push(speech, observation(speechKeys.word!, { f_word: "x" }))).toBe("forbidden");
    expect(await push(owner, observation(speechKeys.word!, { f_nope: "x" }))).toBe("invalid");
    expect(await push(owner, observation(speechKeys.sound!, { f_result: "o_never" }))).toBe(
      "invalid",
    );
  });

  it("the history window and expiry limit a specialist, as for the other trackers", async () => {
    const old = observation(speechKeys.word!, { f_word: "παλιά" });
    old.start_at = new Date(Date.now() - 100 * 86_400_000).toISOString();
    expect(await push(owner, old)).toBe("applied");
    expect((await seen(speech, speechKeys.word!)).map((e) => e.attrs.f_word)).not.toContain(
      "παλιά",
    );
  });

  it("turning a pack off puts its trackers away, and the entries stay", async () => {
    expect((await put(owner, "packs/behaviour", { enabled: false })).status).toBe(200);
    expect((await customs(owner)).find((t) => t.key === abcKey)!.archived).toBe(true);
    expect((await seen(owner, abcKey)).length).toBe(1);
    expect((await put(owner, "packs/behaviour", { enabled: true })).status).toBe(200);
    expect((await customs(owner)).find((t) => t.key === abcKey)!.archived).toBe(false);
  });
});

describe("session notes", () => {
  let goal: Goal;
  let note: CareSession;

  it("only a specialist writes one, for a child they are given, naming only goals they may read", async () => {
    goal = await post<Goal>(speech, "goals", {
      childId: childA,
      discipline: "speech",
      title: "Προτάσεις",
      description: null,
      measure: "help_level",
      baseline: null,
      target: null,
      reviewOn: null,
    });
    const otGoal = await post<Goal>(ot, "goals", {
      childId: childA,
      discipline: "ot",
      title: "Ψαλίδι",
      description: null,
      measure: "help_level",
      baseline: null,
      target: null,
      reviewOn: null,
    });
    await post(parent, "care-sessions", sessionBody(), 403);
    await post(grandparent, "care-sessions", sessionBody(), 404);
    await post(speech, "care-sessions", sessionBody({ childId: crypto.randomUUID() }), 404);
    await post(speech, "care-sessions", sessionBody({ sessionOn: "2999-01-01" }), 400);
    await post(speech, "care-sessions", sessionBody({ extra: 1 }), 400);
    // progress for a goal the note does not list
    await post(
      speech,
      "care-sessions",
      sessionBody({ progress: { [goal.id]: { line: "x" } } }),
      400,
    );
    // someone else's goal (the OT's, shared with nobody)
    await post(speech, "care-sessions", sessionBody({ workedOn: [otGoal.id] }), 400);
    note = await post<CareSession>(
      speech,
      "care-sessions",
      sessionBody({
        workedOn: [goal.id],
        progress: { [goal.id]: { line: "Είπε 3 λέξεις μαζί", help: 2 } },
      }),
    );
    expect(note.discipline).toBe("speech");
    expect(note.specialistName).toBeTruthy();
  });

  it("parents read every note; a specialist their own and their field's; the OT none of them", async () => {
    expect((await notes(owner)).sessions.map((s) => s.id)).toContain(note.id);
    expect((await notes(parent)).sessions.map((s) => s.id)).toContain(note.id);
    // same field, care team on for the author only: they see it, as for goals
    expect((await notes(speech2)).sessions.map((s) => s.id)).toContain(note.id);
    expect((await notes(ot)).sessions).toEqual([]);
    expect((await grandparent.get(url("care-notes"))).status).toBe(404);
  });

  it("another specialist's note may be read, never changed; its author edits it", async () => {
    const res = await speech2.patch(url(`care-sessions/${note.id}`), {
      sessionOn: note.sessionOn,
      attended: true,
      workedOn: [],
      progress: {},
      forHome: "x",
      nextSessionOn: null,
    });
    expect(res.status).toBe(403);
    const ok = await speech.patch(url(`care-sessions/${note.id}`), {
      sessionOn: note.sessionOn,
      attended: true,
      workedOn: note.workedOn,
      progress: note.progress,
      forHome: "Κάθε βράδυ δύο βιβλία",
      nextSessionOn: null,
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as CareSession).forHome).toBe("Κάθε βράδυ δύο βιβλία");
    expect((await ot.patch(url(`care-sessions/${note.id}`), {})).status).toBe(400);
    expect(
      (
        await ot.patch(url(`care-sessions/${note.id}`), {
          sessionOn: note.sessionOn,
          attended: true,
          workedOn: [],
          progress: {},
          forHome: null,
          nextSessionOn: null,
        })
      ).status,
    ).toBe(404);
  });
});

describe("the parents' questions", () => {
  let q: CareQuestion;

  it("a parent asks a specialist who can read it; others cannot ask", async () => {
    const body = { childId: childA, specialistId: speechId, text: "Ν' αρχίσουμε τα κουμπιά;" };
    await post(grandparent, "care-questions", body, 404);
    await post(speech, "care-questions", body, 403);
    await post(parent, "care-questions", { ...body, text: "" }, 400);
    await post(parent, "care-questions", { ...body, text: "x".repeat(301) }, 400);
    await post(parent, "care-questions", { ...body, specialistId: crypto.randomUUID() }, 404);
    // a parent is not a specialist
    await post(
      parent,
      "care-questions",
      { ...body, specialistId: (await owner.me()).user.id },
      404,
    );
    q = await post<CareQuestion>(parent, "care-questions", body);
    expect(q.answeredIn).toBeNull();
  });

  it("the specialist reads only the questions put to them", async () => {
    expect((await notes(speech)).questions.map((x) => x.id)).toContain(q.id);
    expect((await notes(speech2)).questions).toEqual([]);
    expect((await notes(ot)).questions).toEqual([]);
    expect((await notes(owner)).questions.map((x) => x.id)).toContain(q.id);
  });

  it("a paused specialist is not asked", async () => {
    const id = (await speech2.me()).user.id;
    expect((await owner.put(url(`care/${id}`), { paused: true })).status).toBe(200);
    await post(parent, "care-questions", { childId: childA, specialistId: id, text: "Γεια" }, 404);
    await owner.put(url(`care/${id}`), { paused: false });
  });

  it("the next note that was attended answers it; a cancelled visit does not", async () => {
    const other = await post<CareQuestion>(parent, "care-questions", {
      childId: childA,
      specialistId: speechId,
      text: "Και τα παπούτσια;",
    });
    await post(speech, "care-sessions", sessionBody({ attended: false, forHome: null }));
    expect((await notes(owner)).questions.every((x) => x.answeredIn === null)).toBe(true);
    const next = await post<CareSession>(speech, "care-sessions", sessionBody());
    const after = (await notes(owner)).questions;
    expect(after.find((x) => x.id === q.id)!.answeredIn).toBe(next.id);
    expect(after.find((x) => x.id === other.id)!.answeredIn).toBe(next.id);
    // a later question is not answered by an earlier note
    const later = await post<CareQuestion>(parent, "care-questions", {
      childId: childA,
      specialistId: speechId,
      text: "Άλλη μία",
    });
    expect(later.answeredIn).toBeNull();
  });

  it("notes stay with the family when the specialist leaves", async () => {
    expect((await owner.delete(url(`members/${speechId}`))).status).toBe(200);
    await h.sql`update invites set used_by = null where used_by = ${speechId}`;
    await h.sql`delete from users where id = ${speechId}`;
    const mine = (await notes(owner)).sessions;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((s) => s.specialistId === null && s.specialistName === null)).toBe(true);
  });
});
