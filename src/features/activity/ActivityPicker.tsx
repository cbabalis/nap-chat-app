import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  ACTIVITY_NAME_MAX,
  customOf,
  resolveActivity,
  type ActivityChoice,
  type CustomActivity,
} from "../../../shared/activities.ts";
import { ACTIVITY_TYPES } from "../../../shared/trackers.ts";
import { builtInNames } from "./names";

/**
 * The built-in activities, then the family's own, then a field for a new one. These are buttons,
 * not radios: where a choice saves, moving through them with the keyboard must not.
 */
export function ActivityPicker({
  own,
  selected = {},
  onPick,
}: {
  own: CustomActivity[];
  /** The attrs of the entry being edited. */
  selected?: Record<string, unknown>;
  onPick: (choice: ActivityChoice) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const custom = customOf(selected);

  const chip = (key: string, label: string, pressed: boolean, choice: ActivityChoice) => (
    <button
      key={key}
      type="button"
      className="chip"
      aria-pressed={pressed}
      onClick={() => onPick(choice)}
    >
      {label}
    </button>
  );

  function add(e: FormEvent) {
    e.preventDefault();
    const choice = resolveActivity(name, own, builtInNames());
    if (!choice) return;
    setName("");
    onPick(choice);
  }

  return (
    <div className="stack">
      <fieldset className="chips">
        <legend>{t("fields.what")}</legend>
        {ACTIVITY_TYPES.map((type) =>
          chip(type, t(`fields.activityType.${type}`), selected.type === type, {
            type,
            custom: null,
          }),
        )}
      </fieldset>
      {own.length > 0 && (
        <fieldset className="chips">
          <legend>{t("activities.own")}</legend>
          {own.map((a) =>
            chip(a.key, a.label, custom?.key === a.key, { type: "custom", custom: a }),
          )}
        </fieldset>
      )}
      <form className="addrow" onSubmit={add}>
        <input
          aria-label={t("activities.new")}
          placeholder={t("activities.new")}
          enterKeyHint="done"
          maxLength={ACTIVITY_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn btn--secondary">{t("fields.add")}</button>
      </form>
    </div>
  );
}
