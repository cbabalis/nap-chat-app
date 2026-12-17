// "Νέα τροφή;" under a meal (docs/spec/16, M17): when the occupational-therapy pack is on, a new
// food tried at the table is logged on its ladder from the meal itself, so feeding work needs no
// separate logging.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Entry } from "../../../shared/entries.ts";
import { PACK_TRACKERS } from "../../../shared/packs.ts";
import { Chips } from "../../components/Chips";
import { useChildren, useCustomTrackers, useMe } from "../../lib/queries";
import type { LocalDb } from "../../sync/db";
import { createEntry } from "../../sync/entries";

const NEWFOOD = PACK_TRACKERS.ot.find((x) => x.packKey === "newfood")!;
const STEPS = NEWFOOD.fields.find((f) => f.key === "f_step")!.options!;

export function NewFoodOffer({ db, meal }: { db: LocalDb; meal: Entry }) {
  const { t } = useTranslation();
  const me = useMe().data;
  const customs = useCustomTrackers(meal.family_id);
  const child = useChildren(meal.family_id).data?.find((c) => c.id === meal.child_id);
  const tracker = customs.data?.find((x) => x.pack === "ot" && x.packKey === "newfood");
  const [open, setOpen] = useState(false);
  const [food, setFood] = useState("");
  const [step, setStep] = useState("o_ate");
  const [done, setDone] = useState(false);
  if (!me || !tracker || tracker.archived) return null;
  if (!child?.trackers.some((x) => x.key === tracker.key && x.enabled)) return null;
  if (done) return <p className="meta">{t("care.newFoodDone")}</p>;
  if (!open) {
    const foods = Array.isArray(meal.attrs.foods) ? (meal.attrs.foods as { label?: string }[]) : [];
    return (
      <button
        type="button"
        className="btn btn--secondary"
        onClick={() => {
          setFood(foods[0]?.label ?? "");
          setOpen(true);
        }}
      >
        {t("care.newFood")}
      </button>
    );
  }
  return (
    <div className="stack">
      <label className="field">
        {t("care.newFoodWhat")}
        <input maxLength={120} value={food} onChange={(e) => setFood(e.target.value)} />
      </label>
      <Chips<string>
        legend={t("care.newFoodStep")}
        value={step}
        onChange={setStep}
        options={STEPS.map((o) => ({ value: o.key, label: o.label }))}
      />
      <button
        type="button"
        className="btn"
        disabled={food.trim() === ""}
        onClick={() => {
          void createEntry(db, {
            family_id: meal.family_id,
            child_id: meal.child_id,
            tracker_key: tracker.key,
            logged_by: me.user.id,
            start_at: meal.start_at,
            attrs: { f_food: food.trim(), f_step: step },
          }).then(() => setDone(true));
        }}
      >
        {t("care.newFoodSave")}
      </button>
    </div>
  );
}
