// Observation packs (docs/spec/16, M17): ready-made sets of trackers for a therapy's work. Each is
// an ordinary custom tracker (M14) the family gets when a parent turns the pack on, so tiles,
// details sheets, sync, export and insights need nothing of their own.
import type { CustomField } from "./custom.ts";
import { PACKS } from "./specialist.ts";

export { PACKS };
export type Pack = (typeof PACKS)[number];
export const isPack = (v: unknown): v is Pack => (PACKS as readonly unknown[]).includes(v);

export interface PackTracker {
  /** Unique within its pack: letters only, kept on the family's tracker as `pack_key`. */
  packKey: string;
  label: string;
  color: "activity" | "meal" | "mood" | "health" | "toilet";
  icon: "smile" | "people" | "heart" | "ball" | "apple";
  fields: CustomField[];
}

const opts = (list: [string, string][]) => list.map(([key, label]) => ({ key: `o_${key}`, label }));
const f = (
  key: string,
  type: CustomField["type"],
  label: string,
  more: Partial<CustomField> = {},
): CustomField => ({ key: `f_${key}`, type, label, ...more });

const ABC_OTHER: [string, string] = ["other", "Άλλο"];

export const PACK_TRACKERS: Record<Pack, PackTracker[]> = {
  speech: [
    {
      packKey: "word",
      label: "Νέα λέξη",
      color: "mood",
      icon: "smile",
      fields: [
        f("word", "text", "Λέξη"),
        f("context", "enum", "Πού", {
          options: opts([
            ["play", "Παιχνίδι"],
            ["food", "Φαγητό"],
            ["book", "Βιβλίο"],
            ["walk", "Βόλτα"],
            ABC_OTHER,
          ]),
        }),
        f("spont", "yesno", "Μόνος/η του/της"),
      ],
    },
    {
      packKey: "sentence",
      label: "Πρόταση",
      color: "mood",
      icon: "people",
      fields: [f("said", "text", "Τι είπε"), f("words", "number", "Λέξεις", { max: 30 })],
    },
    {
      packKey: "sound",
      label: "Ήχος",
      color: "mood",
      icon: "smile",
      fields: [
        f("sound", "text", "Ήχος"),
        f("result", "enum", "Αποτέλεσμα", {
          options: opts([
            ["right", "Σωστά"],
            ["close", "Σχεδόν"],
            ["wrong", "Όχι"],
          ]),
        }),
      ],
    },
    {
      packKey: "comm",
      label: "Επικοινωνία",
      color: "mood",
      icon: "people",
      fields: [
        f("kind", "multi", "Τι έκανε", {
          options: opts([
            ["started", "Ξεκίνησε κουβέντα"],
            ["asked", "Ρώτησε"],
            ["answered", "Απάντησε"],
          ]),
        }),
      ],
    },
  ],
  ot: [
    {
      packKey: "selfcare",
      label: "Αυτοεξυπηρέτηση",
      color: "activity",
      icon: "ball",
      fields: [
        f("task", "enum", "Τι", {
          options: opts([
            ["dress", "Ντύσιμο"],
            ["shoes", "Παπούτσια"],
            ["buttons", "Κουμπιά"],
            ["cutlery", "Κουτάλι/πιρούνι"],
            ["toilet", "Τουαλέτα"],
            ["wash", "Πλύσιμο χεριών"],
          ]),
        }),
        f("help", "scale5", "Βοήθεια"),
      ],
    },
    {
      packKey: "fine",
      label: "Λεπτή κινητικότητα",
      color: "activity",
      icon: "ball",
      fields: [
        f("act", "enum", "Δραστηριότητα", {
          options: opts([
            ["draw", "Ζωγραφική"],
            ["scissors", "Ψαλίδι"],
            ["puzzle", "Παζλ"],
            ["clay", "Πλαστελίνη"],
            ["beads", "Χάντρες"],
          ]),
        }),
        f("help", "scale5", "Βοήθεια"),
        f("mins", "number", "Λεπτά", { max: 100 }),
      ],
    },
    {
      packKey: "sensory",
      label: "Αισθητηριακή αντίδραση",
      color: "health",
      icon: "heart",
      fields: [
        f("trigger", "enum", "Τι την προκάλεσε", {
          options: opts([
            ["noise", "Θόρυβος"],
            ["clothes", "Υφή ρούχου"],
            ["foodtex", "Υφή φαγητού"],
            ["crowd", "Πολύς κόσμος"],
            ["swing", "Κούνια/κίνηση"],
            ABC_OTHER,
          ]),
        }),
        f("intens", "scale5", "Ένταση"),
        f("mins", "number", "Λεπτά", { max: 100 }),
        f("helped", "text", "Τι βοήθησε"),
      ],
    },
    {
      packKey: "newfood",
      label: "Νέα τροφή",
      color: "meal",
      icon: "apple",
      fields: [
        f("food", "text", "Τροφή"),
        f("step", "enum", "Βήμα", {
          options: opts([
            ["looked", "Κοίταξε"],
            ["touched", "Ακούμπησε"],
            ["smelled", "Μύρισε"],
            ["licked", "Έγλειψε"],
            ["bit", "Δάγκωσε"],
            ["ate", "Έφαγε"],
          ]),
        }),
      ],
    },
  ],
  behaviour: [
    {
      packKey: "abc",
      label: "Δύσκολη στιγμή",
      color: "health",
      icon: "heart",
      fields: [
        f("before", "enum", "Πριν", {
          options: opts([
            ["refused", "Του/της είπαμε όχι"],
            ["change", "Αλλαγή δραστηριότητας"],
            ["tired", "Κούραση ή πείνα"],
            ["noise", "Θόρυβος ή πολύς κόσμος"],
            ["wait", "Αναμονή"],
            ABC_OTHER,
          ]),
        }),
        f("beforet", "text", "Πριν (λεπτομέρειες)"),
        f("what", "enum", "Τι έγινε", {
          options: opts([
            ["cry", "Κλάμα"],
            ["shout", "Φωνές"],
            ["hit", "Χτύπημα ή δάγκωμα"],
            ["throw", "Πέταγμα"],
            ["hide", "Αποχώρησε ή κρύφτηκε"],
            ABC_OTHER,
          ]),
        }),
        f("whatt", "text", "Τι έγινε (λεπτομέρειες)"),
        f("after", "enum", "Μετά", {
          options: opts([
            ["comfort", "Παρηγοριά"],
            ["ignore", "Το αγνοήσαμε"],
            ["switch", "Αλλαγή δραστηριότητας"],
            ["quiet", "Χρόνος ηρεμίας"],
            ABC_OTHER,
          ]),
        }),
        f("intens", "scale5", "Ένταση"),
        f("mins", "number", "Λεπτά", { max: 100 }),
      ],
    },
    {
      packKey: "calm",
      label: "Ηρέμησε μόνος/η",
      color: "mood",
      icon: "smile",
      fields: [
        f("strategy", "enum", "Πώς", {
          options: opts([
            ["breath", "Ανάσες"],
            ["hug", "Αγκαλιά"],
            ["corner", "Γωνιά ηρεμίας"],
            ABC_OTHER,
          ]),
        }),
      ],
    },
  ],
};

/** The pack a specialist's discipline brings along by default (shared/specialist.ts). */
export const packTrackerCount = (pack: Pack) => PACK_TRACKERS[pack].length;
