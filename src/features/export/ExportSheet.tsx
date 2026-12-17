// Export (docs/spec/10): entries as CSV or an Excel workbook, which days, whose and what; a full
// JSON backup; or the printable one-page summary.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import type { Child, Family, FamilyMember } from "../../../shared/api.ts";
import type { DayTags } from "../../../shared/dayTags.ts";
import type { ServerEntry } from "../../../shared/entries.ts";
import { local } from "../../../shared/time.ts";
import {
  DEFAULT_TRACKERS,
  TRACKER_KEYS,
  trackerName,
  trackerOf,
} from "../../../shared/trackers.ts";
import { Chips } from "../../components/Chips";
import { Sheet } from "../../components/Sheet";
import { api } from "../../lib/api";
import { useCustomTrackers } from "../../lib/queries";
import { isStandalone, platform } from "../../lib/platform";
import { mealSlots } from "../today/tiles";
import { periodRange, toCsv, transliterate, type ExportContext, type Period } from "./csv";
import { backup, workbookSheets } from "./files";
import { toXlsx } from "./xlsx";

const PERIODS: Period[] = ["week", "month", "quarter", "all", "range"];
const FORMATS = ["csv", "xlsx", "json", "pdf"] as const;
type Format = (typeof FORMATS)[number];

const TYPES: Record<Exclude<Format, "pdf">, string> = {
  csv: "text/csv;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  json: "application/json",
};

/** An event handler's "now", kept out of the render where the linter looks for impurity. */
const wallClock = () => Date.now();

/** Downloads are unreliable in an installed iOS app, so there the file is shared instead. */
async function save(name: string, content: BlobPart, type: string) {
  const file = new File([content], name, { type });
  if (isStandalone() && platform() !== "other" && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] });
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ExportSheet({
  family,
  childList,
  members,
  onClose,
}: {
  family: Family;
  childList: Child[];
  members: FamilyMember[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id: familyId, timezone } = family;
  const [format, setFormat] = useState<Format>("csv");
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [childId, setChildId] = useState("all");
  // The basics, and whatever else some child has on.
  const customs = useCustomTrackers(familyId).data ?? [];
  // ...and every tracker of the family's own, put away or not: what it recorded is still theirs.
  const offered: string[] = [
    ...TRACKER_KEYS.filter(
      (key) =>
        (DEFAULT_TRACKERS as readonly string[]).includes(key) ||
        childList.some((c) => c.trackers.some((x) => x.key === key && x.enabled)),
    ),
    ...customs.map((x) => x.key),
  ];
  // What was taken off, so a list that arrives later is on by default.
  const [off, setOff] = useState<string[]>([]);
  const trackers = offered.filter((k) => !off.includes(k));
  const [state, setState] = useState<"idle" | "busy" | "empty" | "error">("idle");
  const custom = period === "range";
  const table = format === "csv" || format === "xlsx";
  // The summary is about one child.
  const summaryChild = childId === "all" ? childList[0]?.id : childId;
  const ready =
    (!table || trackers.length > 0) &&
    (format === "json" || !custom || (from !== "" && to !== "" && from <= to)) &&
    (format !== "pdf" || !!summaryChild);

  async function run() {
    const today = local(wallClock(), timezone).date;
    const range =
      format === "json" || period === "all"
        ? null
        : period === "range"
          ? { from, to }
          : periodRange(period, today);
    if (format === "pdf") {
      const q = new URLSearchParams({ child: summaryChild!, ...(range ?? {}) });
      return navigate(`/export/summary?${q.toString()}`);
    }
    setState("busy");
    try {
      const wanted = range ? `?from=${range.from}&to=${range.to}` : "";
      const { entries, day_tags = [] } = await api<{
        entries: ServerEntry[];
        day_tags?: DayTags[];
      }>("GET", `/api/families/${familyId}/export${wanted}`);
      if (format === "json") {
        const file = backup({
          family,
          children: childList,
          members,
          entries,
          dayTags: day_tags,
          customTrackers: customs,
          exportedAt: new Date(),
        });
        await save(
          `nap-chat_${transliterate(family.name)}_${today}.json`,
          JSON.stringify(file, null, 2),
          TYPES.json,
        );
        return setState("idle");
      }
      const chosen = entries.filter(
        (e) => (childId === "all" || e.child_id === childId) && trackers.includes(e.tracker_key),
      );
      const ctx: ExportContext = {
        t,
        timezone,
        childName: (id) => childList.find((c) => c.id === id)?.name ?? "",
        mealName: (id, key) => {
          const child = childList.find((c) => c.id === id);
          return child && mealSlots(child).find((s) => s.key === key)?.label;
        },
        memberName: (id) => {
          const m = members.find((x) => x.userId === id);
          return m?.label ?? m?.displayName ?? t("family.formerMember");
        },
        dayTags: day_tags.filter((x) => childId === "all" || x.child_id === childId),
        from: range?.from ?? "",
        to: range?.to ?? "",
      };
      const csv = toCsv(chosen, ctx);
      if (csv.trim().split("\r\n").length < 2) return setState("empty");
      const only = childList.length === 1 ? childList[0] : childList.find((c) => c.id === childId);
      const who = only ? transliterate(only.name) : "all";
      const name = `routine_${who}_${range ? `${range.from}_${range.to}` : "all"}`;
      if (format === "csv") {
        await save(`${name}.csv`, csv, TYPES.csv);
      } else {
        const now = local(wallClock(), timezone);
        const sheets = workbookSheets(chosen, {
          ...ctx,
          slotsOf: (id) => {
            const child = childList.find((c) => c.id === id);
            return child ? mealSlots(child) : [];
          },
          exportedAt: now,
          chosen: {
            period: range ? `${range.from} – ${range.to}` : t("export.all"),
            children: only?.name ?? t("export.allChildren"),
            trackers: trackers
              .map((k) => trackerName(t, trackerOf(k)).replaceAll("\u00ad", ""))
              .join(", "),
          },
        });
        const bytes = await toXlsx(sheets);
        await save(`${name}.xlsx`, bytes as BlobPart, TYPES.xlsx);
      }
      setState("idle");
    } catch (error) {
      // Closing the share sheet is not a failure.
      setState((error as Error).name === "AbortError" ? "idle" : "error");
    }
  }

  const changed = () => setState("idle");

  return (
    <Sheet title={t("export.title")} onClose={onClose}>
      <Chips<Format>
        legend={t("export.format")}
        value={format}
        onChange={(v) => {
          setFormat(v);
          changed();
        }}
        options={FORMATS.map((v) => ({ value: v, label: t(`export.formats.${v}`) }))}
      />
      {format === "json" && <p className="muted">{t("export.backupHelp")}</p>}
      {format === "pdf" && <p className="muted">{t("export.summaryHelp")}</p>}
      {format !== "json" && (
        <Chips<Period>
          legend={t("export.period")}
          value={period}
          onChange={(v) => {
            setPeriod(v);
            changed();
          }}
          options={PERIODS.map((v) => ({ value: v, label: t(`export.${v}`) }))}
        />
      )}
      {format !== "json" && custom && (
        <div className="row">
          <label className="field">
            {t("export.from")}
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            {t("export.to")}
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      )}
      {format !== "json" && childList.length > 1 && (
        <Chips
          legend={t("export.child")}
          value={format === "pdf" ? (summaryChild ?? "") : childId}
          onChange={(id) => {
            setChildId(id);
            changed();
          }}
          options={[
            ...(format === "pdf" ? [] : [{ value: "all", label: t("export.allChildren") }]),
            ...childList.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      )}
      {table && (
        <Chips
          legend={t("export.trackers")}
          value={trackers}
          onChange={(key) => {
            setOff((all) => (all.includes(key) ? all.filter((x) => x !== key) : [...all, key]));
            changed();
          }}
          options={offered.map((key) => ({
            value: key,
            label: trackerName(t, trackerOf(key)).replace(/­/g, ""),
          }))}
        />
      )}
      {state === "empty" && <p role="status">{t("export.empty")}</p>}
      {state === "error" && (
        <p className="error" role="alert">
          {t("export.failed")}
        </p>
      )}
      <button
        type="button"
        className="btn"
        disabled={!ready || state === "busy"}
        onClick={() => void run()}
      >
        {t(`export.download.${format}`)}
      </button>
    </Sheet>
  );
}
