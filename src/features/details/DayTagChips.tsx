// "Ετικέτα ημέρας" in the details sheet (docs/spec/05): marks the whole child-day of the entry.
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { DAY_TAGS, type DayTag } from "../../../shared/dayTags.ts";
import { Chips } from "../../components/Chips";
import type { LocalDb } from "../../sync/db";
import { dayTagsOf, setDayTag } from "../../sync/dayTags";

export function DayTagChips({
  db,
  familyId,
  childId,
  day,
  offerSick,
}: {
  db: LocalDb;
  familyId: string;
  childId: string;
  /** The child-day, "YYYY-MM-DD". */
  day: string;
  /** A fever or symptom was logged: ask once whether the day was a sick one. */
  offerSick?: boolean;
}) {
  const { t } = useTranslation();
  const tags = useLiveQuery(() => dayTagsOf(db, childId, day), [db, childId, day]);
  if (!tags) return null;
  const toggle = (tag: DayTag, on = !tags.includes(tag)) =>
    void setDayTag(db, { familyId, childId, day }, tag, on);

  return (
    <div className="stack">
      {offerSick && !tags.includes("sick") && (
        <div className="tip row" role="status">
          <span>{t("dayTag.offerSick")}</span>
          <button type="button" className="btn btn--secondary" onClick={() => toggle("sick", true)}>
            {t("dayTag.markSick")}
          </button>
        </div>
      )}
      <Chips
        legend={t("fields.dayTag")}
        value={tags as DayTag[]}
        onChange={(tag) => toggle(tag)}
        options={DAY_TAGS.map((tag) => ({ value: tag, label: t(`fields.dayTags.${tag}`) }))}
      />
    </div>
  );
}
