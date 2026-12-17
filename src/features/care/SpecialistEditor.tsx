// What a specialist is given (docs/spec/16): field, title, the daily logs they may see and how far
// back, packs, the shared care team and the last day. The server checks every value again.
import { useTranslation } from "react-i18next";
import {
  DISCIPLINES,
  PACKS,
  SPECIALIST_HISTORY_DAYS,
  SPECIALIST_TRACKERS,
  SUGGESTED_TRACKERS,
  defaultSpecialistGrant,
  type SpecialistGrant,
} from "../../../shared/specialist.ts";
import { Chips } from "../../components/Chips";
import { trackerList } from "./scope";

const toggle = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

export function SpecialistEditor({
  value,
  onChange,
  today,
  fresh = false,
}: {
  value: SpecialistGrant;
  onChange: (next: SpecialistGrant) => void;
  /** "YYYY-MM-DD", the earliest last day. */
  today: string;
  /** A new invite: picking a field also picks what that field usually needs. */
  fresh?: boolean;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<SpecialistGrant>) => onChange({ ...value, ...patch });
  const pick = (d: SpecialistGrant["discipline"]) => {
    if (!fresh) return set({ discipline: d });
    const suggested = defaultSpecialistGrant(d, today);
    set({
      discipline: d,
      see_trackers: [...SUGGESTED_TRACKERS[d]],
      packs: suggested.packs,
    });
  };
  const trackerName = (k: string) => trackerList(t, [k]);
  return (
    <div className="stack">
      <Chips<SpecialistGrant["discipline"]>
        legend={t("care.discipline")}
        value={value.discipline}
        onChange={pick}
        options={DISCIPLINES.map((d) => ({ value: d, label: t(`care.disciplines.${d}`) }))}
      />
      <label className="field">
        {t("care.titleField")}
        <input
          maxLength={40}
          value={value.title}
          onChange={(e) => set({ title: e.target.value })}
        />
      </label>
      <Chips<(typeof SPECIALIST_TRACKERS)[number]>
        legend={t("care.sees")}
        value={value.see_trackers}
        onChange={(k) => set({ see_trackers: toggle(value.see_trackers, k) })}
        options={SPECIALIST_TRACKERS.map((k) => ({ value: k, label: trackerName(k) }))}
      />
      {fresh && <p className="meta">{t("care.suggested")}</p>}
      <Chips<`${(typeof SPECIALIST_HISTORY_DAYS)[number]}`>
        legend={t("care.history")}
        value={`${value.history_days}`}
        onChange={(d) => set({ history_days: Number(d) as SpecialistGrant["history_days"] })}
        options={SPECIALIST_HISTORY_DAYS.map((d) => ({
          value: `${d}` as const,
          label: t("family.days", { count: d }),
        }))}
      />
      <Chips<(typeof PACKS)[number]>
        legend={t("care.packsField")}
        value={value.packs}
        onChange={(p) => set({ packs: toggle(value.packs, p) })}
        options={PACKS.map((p) => ({ value: p, label: t(`care.packs.${p}`) }))}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={value.care_team}
          onChange={(e) => set({ care_team: e.target.checked })}
        />
        {t("care.careTeamShare")}
      </label>
      <label className="field">
        {t("grant.validUntil")}
        <input
          type="date"
          min={today}
          value={value.valid_until}
          onChange={(e) => set({ valid_until: e.target.value })}
        />
      </label>
    </div>
  );
}
