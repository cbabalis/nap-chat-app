// Τάσεις (docs/spec/10): "Δείξε [μέτρο] για [καταγραφή] ανά [ιδιότητα] στις [περίοδος]", answered
// on the device from what it already holds, with one plain finding and the n behind each group.
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_QUESTIONS,
  METRICS,
  PERIOD_DAYS,
  SUBJECTS,
  SUBJECT_DEFS,
  SUBJECT_METRICS,
  groupsFor,
  type GroupKey,
  type InsightQuery,
  type SubjectKey,
} from "../../../shared/insights.ts";
import { can } from "../../../shared/policy.ts";
import { addDays } from "../../../shared/time.ts";
import { currentDay } from "../../../shared/today.ts";
import { ChartArt } from "../../components/Art";
import { Sheet } from "../../components/Sheet";
import { LoadError, Loading } from "../../components/Status";
import { TRACKERS } from "../../../shared/trackers.ts";
import { api } from "../../lib/api";
import { customDef } from "../../../shared/custom.ts";
import { refreshFamily, useCustomTrackers, useSavedQueries } from "../../lib/queries";
import { ChildHeader } from "../today/ChildHeader";
import { mealSlots, slotName } from "../today/tiles";
import { useToday } from "../today/useToday";
import { clockDelta, finding, type Group, type InsightResult } from "./engine";
import { findingText, formatValue, groupLabel, type LabelContext } from "./format";
import { useInsight } from "./useInsight";
import "./insights.css";

/** How far back the device keeps entries. */
const DAYS_KEPT = 120;

type Picker = "metric" | "subject" | "group" | "period";

const sameQuery = (a: InsightQuery, b: InsightQuery) => JSON.stringify(a) === JSON.stringify(b);

export function InsightsScreen() {
  const { t, i18n } = useTranslation();
  const today = useToday();
  const { db, family, children, child, pickChild, entries, now, nameOf } = today;
  const allowed =
    !!family.data && can({ role: family.data.role, childIds: null, grant: null }, "viewInsights");
  const saved = useSavedQueries(family.data?.id, allowed);
  // The family's own trackers and an observation pack's can be asked about too (M17).
  const customs = (useCustomTrackers(family.data?.id, allowed).data ?? []).filter(
    (c) => !c.archived,
  );
  const tags = useLiveQuery(
    async () =>
      db && child
        ? db.dayTags.where("[child_id+day]").between([child.id, ""], [child.id, "￿"]).toArray()
        : [],
    [db, child?.id],
  );
  const enabled = new Set(child?.trackers.filter((x) => x.enabled).map((x) => x.key) ?? []);
  const defaults = DEFAULT_QUESTIONS.filter((d) => d.needs.every((k) => enabled.has(k)));
  const [chosen, setChosen] = useState<InsightQuery>();
  const query = chosen ?? defaults[0]?.query ?? DEFAULT_QUESTIONS[0]!.query;
  const [picker, setPicker] = useState<Picker>();
  const [naming, setNaming] = useState<string | null>(null);

  // A minute's tick does not change the answer; the day does.
  const day =
    family.data && entries ? currentDay({ entries, now, timezone: family.data.timezone }) : "";
  const input = useMemo(
    () =>
      family.data && entries && tags && allowed
        ? { query, entries, dayTags: tags, timezone: family.data.timezone, now }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `day` stands for `now`
    [query, entries, tags, family.data?.timezone, allowed, day],
  );
  const result = useInsight(input);

  const save = useMutation({
    mutationFn: (name: string) =>
      api("POST", `/api/families/${family.data!.id}/saved-queries`, { name, query }),
    onSuccess: async () => {
      setNaming(null);
      await refreshFamily(family.data!.id);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api("DELETE", `/api/families/${family.data!.id}/saved-queries/${id}`),
    onSuccess: () => refreshFamily(family.data!.id),
  });

  if (family.isError || children.isError) {
    return (
      <LoadError
        retry={() => {
          void family.refetch();
          void children.refetch();
        }}
      />
    );
  }
  if (!family.data || !child || !entries) return <Loading />;
  if (!allowed) {
    return (
      <div className="page">
        <h1>{t("app.tabs.insights")}</h1>
        <div className="empty">
          <ChartArt />
          <p className="muted">{t("insights.parentsOnly")}</p>
        </div>
      </div>
    );
  }

  const slots = mealSlots(child);
  const labels: LabelContext = { t, lang: i18n.language, memberName: nameOf, slots };
  const set = (patch: Partial<InsightQuery>) => {
    setChosen({ ...query, ...patch });
    setPicker(undefined);
  };
  const subjects = SUBJECTS.filter((s) => enabled.has(SUBJECT_DEFS[s].tracker));
  const ownTrackers = customs.filter((c) => enabled.has(c.key));
  const subjectName = (s: SubjectKey, slot: string | null) => {
    const named = slot && slots.find((x) => x.key === slot);
    if (s === "custom") return customs.find((c) => c.key === query.custom)?.label ?? "";
    return named ? slotName(t, named).replaceAll("­", "") : t(`insights.subjects.${s}`);
  };
  const periodName = (p: InsightQuery["period"]) =>
    "last" in p
      ? t("insights.periods.last", { count: p.last })
      : "month" in p
        ? t("insights.periods.month")
        : t("insights.periods.range", { from: short(p.from), to: short(p.to) });
  const short = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

  const option = (key: string, label: string, pressed: boolean, pick: () => void) => (
    <button key={key} type="button" className="chip" aria-pressed={pressed} onClick={pick}>
      {label}
    </button>
  );
  const blank = (name: string, value: string, which: Picker) => (
    <button
      type="button"
      className="insights__blank"
      aria-label={`${name}: ${value}`}
      onClick={() => setPicker(which)}
    >
      {value}
    </button>
  );
  const groupName = (g: GroupKey | null) => t(`insights.groups.${g ?? "none"}`);

  const found = result && query.groupBy ? finding(result) : null;

  return (
    <div className="page insights">
      <h1>{t("app.tabs.insights")}</h1>
      <ChildHeader child={child} childList={children.data!} now={now} onPick={pickChild} />

      <p className="insights__sentence">
        {t("insights.show")}{" "}
        {blank(t("insights.metric"), t(`insights.metrics.${query.metric}`), "metric")}{" "}
        {t("insights.for")}{" "}
        {blank(t("insights.subject"), subjectName(query.subject, query.slot), "subject")}{" "}
        {t("insights.by")} {blank(t("insights.group"), groupName(query.groupBy), "group")}{" "}
        {t("insights.in")} {blank(t("insights.period"), periodName(query.period), "period")}
      </p>
      <div className="chips">
        <label className="chip">
          <input
            type="checkbox"
            checked={query.skipTags.includes("sick")}
            onChange={(e) => set({ skipTags: e.target.checked ? ["sick"] : [] })}
          />
          {t("insights.skipSick")}
        </label>
        <label className="chip">
          <input
            type="checkbox"
            checked={query.compare}
            disabled={"last" in query.period && query.period.last > DAYS_KEPT / 2}
            onChange={(e) => set({ compare: e.target.checked })}
          />
          {t("insights.compare")}
        </label>
        <label className="chip">
          <input
            type="checkbox"
            checked={query.dayMode === "calendar"}
            onChange={(e) => set({ dayMode: e.target.checked ? "calendar" : "child" })}
          />
          {t("insights.calendarDays")}
        </label>
      </div>

      {!result ? (
        <Loading />
      ) : (
        <Answer
          result={result}
          query={query}
          labels={labels}
          finding={found && findingText(found, result, query.groupBy!, labels)}
        />
      )}

      <section className="stack" aria-labelledby="saved">
        <h2 id="saved">{t("insights.saved")}</h2>
        <div className="chips">
          {defaults.map((d) =>
            option(d.key, t(`insights.defaults.${d.key}`), sameQuery(d.query, query), () =>
              setChosen(d.query),
            ),
          )}
          {(saved.data ?? []).map((s) => (
            <span key={s.id} className="insights__saved">
              {option(s.id, s.name, sameQuery(s.query, query), () => setChosen(s.query))}
              <button
                type="button"
                className="btn btn--text"
                aria-label={t("insights.deleteSaved", { name: s.name })}
                onClick={() => remove.mutate(s.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        {naming === null ? (
          <button type="button" className="btn btn--secondary" onClick={() => setNaming("")}>
            {t("insights.saveQuestion")}
          </button>
        ) : (
          <form
            className="addrow"
            onSubmit={(e) => {
              e.preventDefault();
              if (naming.trim()) save.mutate(naming.trim());
            }}
          >
            <input
              aria-label={t("insights.questionName")}
              placeholder={t("insights.questionName")}
              maxLength={60}
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
            />
            <button className="btn" disabled={save.isPending || !naming.trim()}>
              {t("app.save")}
            </button>
          </form>
        )}
        {(save.isError || remove.isError) && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
      </section>

      {picker === "metric" && (
        <Sheet title={t("insights.metric")} onClose={() => setPicker(undefined)}>
          <div className="chips">
            {SUBJECT_METRICS[query.subject].map((m) =>
              option(m, t(`insights.metrics.${m}`), m === query.metric, () => set({ metric: m })),
            )}
          </div>
        </Sheet>
      )}
      {picker === "subject" && (
        <Sheet title={t("insights.subject")} onClose={() => setPicker(undefined)}>
          <div className="chips">
            {subjects.flatMap((s) => {
              const pick = (slot: string | null) => () => {
                const metrics = SUBJECT_METRICS[s];
                const groups = groupsFor(s);
                set({
                  subject: s,
                  custom: null,
                  slot,
                  metric: metrics.includes(query.metric) ? query.metric : metrics[0]!,
                  groupBy: query.groupBy && groups.includes(query.groupBy) ? query.groupBy : null,
                });
              };
              const one = option(
                s,
                t(`insights.subjects.${s}`),
                query.subject === s && !query.slot,
                pick(null),
              );
              if (s !== "meal") return [one];
              return [
                one,
                ...slots
                  .filter((x) => !x.hidden)
                  .map((x) =>
                    option(
                      `meal:${x.key}`,
                      subjectName("meal", x.key),
                      query.slot === x.key,
                      pick(x.key),
                    ),
                  ),
              ];
            })}
            {ownTrackers.map((c) =>
              option(c.key, c.label, query.subject === "custom" && query.custom === c.key, () =>
                set({
                  subject: "custom",
                  custom: c.key,
                  slot: null,
                  metric: "perDay",
                  groupBy:
                    query.groupBy && groupsFor("custom").includes(query.groupBy)
                      ? query.groupBy
                      : null,
                }),
              ),
            )}
          </div>
        </Sheet>
      )}
      {picker === "group" && (
        <Sheet title={t("insights.group")} onClose={() => setPicker(undefined)}>
          <div className="chips">
            {option("none", groupName(null), query.groupBy === null, () => set({ groupBy: null }))}
            {groupsFor(query.subject).map((g) =>
              option(g, groupName(g), query.groupBy === g, () => set({ groupBy: g })),
            )}
          </div>
        </Sheet>
      )}
      {picker === "period" && (
        <PeriodSheet
          query={query}
          today={day}
          name={periodName}
          onPick={(period) =>
            set({
              period,
              compare: query.compare && "last" in period && period.last <= DAYS_KEPT / 2,
            })
          }
          onClose={() => setPicker(undefined)}
        />
      )}
    </div>
  );
}

function PeriodSheet({
  query,
  today,
  name,
  onPick,
  onClose,
}: {
  query: InsightQuery;
  today: string;
  name: (p: InsightQuery["period"]) => string;
  onPick: (p: InsightQuery["period"]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const first = addDays(today, 1 - DAYS_KEPT);
  const [from, setFrom] = useState(addDays(today, -13));
  const [to, setTo] = useState(today);
  const current = JSON.stringify(query.period);
  const choices: InsightQuery["period"][] = [
    ...PERIOD_DAYS.map((last) => ({ last })),
    { month: "this" as const },
  ];
  return (
    <Sheet title={t("insights.period")} onClose={onClose}>
      <div className="chips">
        {choices.map((p) => (
          <button
            key={JSON.stringify(p)}
            type="button"
            className="chip"
            aria-pressed={JSON.stringify(p) === current}
            onClick={() => onPick(p)}
          >
            {name(p)}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (from && to) onPick({ from, to });
        }}
      >
        <label className="field">
          {t("export.from")}
          <input
            type="date"
            min={first}
            max={today}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="field">
          {t("export.to")}
          <input
            type="date"
            min={first}
            max={today}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <button className="btn btn--secondary">{t("insights.periods.apply")}</button>
      </form>
    </Sheet>
  );
}

function Answer({
  result,
  query,
  labels,
  finding,
}: {
  result: InsightResult;
  query: InsightQuery;
  labels: LabelContext;
  finding: string | null;
}) {
  const { t, lang } = labels;
  const value = (v: number | null) => formatValue(t, lang, result.unit, v);
  const n = (count: number) =>
    t(result.nKind === "days" ? "insights.nDays" : "insights.nEntries", { count });
  const color =
    query.subject === "custom"
      ? (customDef(query.custom ?? "")?.color ?? "var(--t-activity)")
      : TRACKERS[SUBJECT_DEFS[query.subject].tracker as "meal"].color;

  if (result.overall.n === 0) {
    return <p className="muted">{t("insights.empty")}</p>;
  }

  let body: ReactNode = null;
  if (query.groupBy && result.groups.length === 2) {
    body = (
      <div className="insights__pair">
        {result.groups.map((g) => (
          <div key={g.key} className="card">
            <span className="meta">{groupLabel(query.groupBy!, g, labels)}</span>
            <strong>{value(g.value)}</strong>
            <span className="meta">{n(g.n)}</span>
          </div>
        ))}
      </div>
    );
  } else if (query.groupBy && result.groups.length) {
    const clock = result.unit === "clock";
    const at = (g: Group) => (clock ? clockDelta(g.value, result.overall.value ?? 0) : g.value);
    const values = result.groups.map(at);
    const lo = clock ? Math.min(...values) : 0;
    const hi = Math.max(...values, lo + (clock ? 1 : 0));
    const span = hi - lo || 1;
    body = (
      <ul className={`insights__bars${clock ? " insights__bars--dots" : ""}`}>
        {result.groups.map((g) => {
          const share = (at(g) - lo) / span;
          return (
            <li key={g.key}>
              <span className="insights__label">{groupLabel(query.groupBy!, g, labels)}</span>
              <span className="insights__track" aria-hidden="true">
                <i
                  style={
                    (clock
                      ? { left: `calc(${share * 100}% - 5px)` }
                      : { width: `${Math.max(share * 100, 1)}%` }) as CSSProperties
                  }
                />
              </span>
              <span className="insights__value">
                {value(g.value)}
                <small>{n(g.n)}</small>
              </span>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section
      className="stack insights__answer"
      style={{ "--c": color } as CSSProperties}
      aria-live="polite"
    >
      <div className="insights__overall">
        <span className="meta">{t("insights.overall")}</span>
        <strong>{value(result.overall.value)}</strong>
        <span className="meta">{n(result.overall.n)}</span>
        {result.previous && (
          <span className="meta">
            {t("insights.previous", { value: value(result.previous.value) })} ·{" "}
            {n(result.previous.n)}
          </span>
        )}
      </div>
      {finding && <p className="insights__finding">{finding}</p>}
      {body}
      {METRICS[query.metric].unit === "clock" && query.groupBy && result.groups.length > 2 && (
        <p className="meta">{t("insights.clockNote")}</p>
      )}
    </section>
  );
}
