// Somebody else already logged this: say so before making a second one (docs/spec/05).
import { useTranslation } from "react-i18next";
import type { Entry, Food } from "../../../shared/entries.ts";
import { Sheet } from "../../components/Sheet";

export function DuplicateSheet({
  entry,
  title,
  who,
  time,
  editable,
  onOpen,
  onAnother,
  onClose,
}: {
  entry: Entry;
  title: string;
  who: string;
  time: string;
  editable: boolean;
  onOpen: () => void;
  onAnother: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const meal = entry.tracker_key === "meal";
  const what = [
    typeof entry.attrs.amount === "number" ? t(`fields.amount.${entry.attrs.amount}`) : "",
    ((entry.attrs.foods ?? []) as Food[]).map((f) => f.label).join(", "),
  ].filter(Boolean);

  return (
    <Sheet
      title={t("duplicate.title", { name: title })}
      onClose={onClose}
      footer={
        <div className="stack">
          <button type="button" className="btn" onClick={onOpen}>
            {t(editable ? "duplicate.addToIt" : "duplicate.view")}
          </button>
          <button type="button" className="btn btn--secondary" onClick={onAnother}>
            {t(meal ? "duplicate.anotherMeal" : "duplicate.another")}
          </button>
          <button type="button" className="btn btn--text" onClick={onClose}>
            {t("app.cancel")}
          </button>
        </div>
      }
    >
      <p>{[t("duplicate.by", { name: who, time }), ...what].join(" · ")}</p>
    </Sheet>
  );
}
