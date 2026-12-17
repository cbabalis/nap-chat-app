// What a teacher may log, and when (docs/spec/09). Edited only by an owner or a parent, in the
// family's time zone; the server checks every value again.
import { useTranslation } from "react-i18next";
import { TEACHER_TRACKERS, type TeacherGrant } from "../../../shared/grant.ts";
import { TRACKERS, type MealSlot } from "../../../shared/trackers.ts";
import { Chips } from "../../components/Chips";
import { TimeSelect } from "../../components/TimeSelect";
import { slotName } from "../today/tiles";

const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

const toggle = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

export function GrantEditor({
  value,
  onChange,
  slots,
}: {
  value: TeacherGrant;
  onChange: (next: TeacherGrant) => void;
  /** The chosen children's meal slots, each once. */
  slots: MealSlot[];
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<TeacherGrant>) => onChange({ ...value, ...patch });
  const chosenSlots = value.slots ?? slots.map((s) => s.key);
  return (
    <div className="stack">
      <Chips<TeacherGrant["trackers"][number]>
        legend={t("grant.trackers")}
        value={value.trackers}
        onChange={(k) => set({ trackers: toggle(value.trackers, k) })}
        options={TEACHER_TRACKERS.map((k) => ({
          value: k,
          label: t(TRACKERS[k].labelKey).replaceAll("­", ""),
        }))}
      />
      {value.trackers.includes("meal") && slots.length > 0 && (
        <Chips
          legend={t("grant.slots")}
          value={chosenSlots}
          onChange={(k) => set({ slots: toggle(chosenSlots, k) })}
          options={slots.map((s) => ({
            value: s.key,
            label: slotName(t, s).replaceAll("­", ""),
          }))}
        />
      )}
      <Chips
        className="chips--week"
        legend={t("grant.weekdays")}
        value={value.weekdays.map(String)}
        onChange={(d) => set({ weekdays: toggle(value.weekdays, Number(d)).sort((a, b) => a - b) })}
        options={DAYS.map((d) => ({ value: d, label: t(`onboarding.weekdays.${d}`) }))}
      />
      <div className="row">
        <TimeSelect
          label={t("onboarding.from")}
          value={value.start}
          onChange={(v) => set({ start: v })}
        />
        <TimeSelect
          label={t("onboarding.to")}
          value={value.end}
          onChange={(v) => set({ end: v })}
        />
      </div>
      <label className="field">
        {t("grant.validUntil")}
        <input
          type="date"
          value={value.valid_until ?? ""}
          onChange={(e) => set({ valid_until: e.target.value || undefined })}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.home_summary}
          onChange={(e) => set({ home_summary: e.target.checked })}
        />
        {t("grant.homeSummary")}
      </label>
      <p className="meta">{t("grant.help")}</p>
    </div>
  );
}
