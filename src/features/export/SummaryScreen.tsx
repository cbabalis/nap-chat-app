// The printable summary (docs/spec/10): one A4 page for one child and period, saved as a PDF
// with the browser's own print dialog. Owners and parents only, like every export.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import type { DayTags } from "../../../shared/dayTags.ts";
import type { Entry, ServerEntry } from "../../../shared/entries.ts";
import { hhmm, local } from "../../../shared/time.ts";
import { LoadError, Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { formatMinutes } from "../../lib/duration";
import { useFamilyData } from "../family/useFamilyData";
import { findings } from "../insights/weekFinding";
import { mealSlots, slotName } from "../today/tiles";
import { withDays } from "./csv";
import { averages, dayRows } from "./days";
import "./report.css";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function SummaryScreen() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const { family, children, members, may } = useFamilyData();
  const childId = params.get("child") ?? "";
  const from = DAY.test(params.get("from") ?? "") ? params.get("from")! : "";
  const to = DAY.test(params.get("to") ?? "") ? params.get("to")! : "";
  const allowed = !!family.data && may("export");
  const fid = family.data?.id;
  const data = useQuery({
    queryKey: ["family", fid, "summary", from, to],
    queryFn: () =>
      api<{ entries: ServerEntry[]; day_tags?: DayTags[] }>(
        "GET",
        `/api/families/${fid}/export${from && to ? `?from=${from}&to=${to}` : ""}`,
      ),
    enabled: allowed,
    // A snapshot: printing should not change under the reader's eyes.
    staleTime: Infinity,
  });

  const child = children.data?.find((c) => c.id === childId);
  const timezone = family.data?.timezone ?? "UTC";
  const summary = useMemo(() => {
    if (!data.data || !child) return null;
    // The moment of the snapshot.
    const now = data.dataUpdatedAt;
    const today = local(now, timezone).date;
    const mine = data.data.entries.filter((e) => e.child_id === child.id);
    const tags = (data.data.day_tags ?? []).filter((x) => x.child_id === child.id);
    // "All": from the first day there is anything.
    const first = withDays(mine, timezone).reduce((m, { day }) => (day < m ? day : m), today);
    const period = { from: from || first, to: to || today };
    const rows = dayRows(mine, { timezone, dayTags: tags, ...period });
    const enabled = new Set(child.trackers.filter((x) => x.enabled).map((x) => x.key));
    const entries: Entry[] = mine.map((e) => ({ ...e, sync_state: "synced" }));
    const memberName = (id: string) => {
      const m = members.data?.find((x) => x.userId === id);
      return m?.label ?? m?.displayName ?? "";
    };
    const found = findings(
      {
        t,
        lang: i18n.language,
        memberName,
        slots: mealSlots(child),
        entries,
        tags,
        timezone,
        now,
        enabled,
      },
      period,
      undefined,
      4,
    );
    return { period, averages: averages(rows), found, made: local(now, timezone) };
  }, [data.data, data.dataUpdatedAt, child, timezone, from, to, members.data, t, i18n.language]);

  if (family.data && !allowed) return <Navigate to="/" replace />;
  if (data.isError) return <LoadError retry={() => void data.refetch()} />;
  if (!family.data || !children.data || data.isPending) return <Loading />;
  if (!child) return <Navigate to="/family" replace />;
  if (!summary) return <Loading />;

  const a = summary.averages;
  const date = (d: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${d}T12:00:00Z`));
  const number = (v: number, digits = 1) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits }).format(v);
  const minutes = (m: number | null) => (m === null ? "–" : formatMinutes(t, Math.round(m)));
  const clock = (m: number | null) => (m === null ? "–" : hhmm(m));
  const slots = mealSlots(child).filter((s) => a.meals.has(s.key));
  const enabled = (key: string) => child.trackers.some((x) => x.key === key && x.enabled);

  return (
    <main className="report">
      <div className="report__tools">
        <Link className="btn btn--secondary" to="/family">
          {t("summary.back")}
        </Link>
        <button type="button" className="btn" onClick={() => window.print()}>
          {t("summary.print")}
        </button>
      </div>
      <article className="report__page" aria-labelledby="summary-title">
        <header className="report__head">
          <h1 id="summary-title">{t("summary.title", { name: child.name })}</h1>
          <p>
            {date(summary.period.from)} – {date(summary.period.to)} ·{" "}
            {t("summary.days", { count: a.days })}
          </p>
        </header>

        {a.days === 0 ? (
          <p>{t("export.empty")}</p>
        ) : (
          <>
            <section aria-labelledby="summary-sleep">
              <h2 id="summary-sleep">{t("summary.sleep")}</h2>
              <dl className="report__stats">
                <div>
                  <dt>{t("summary.night")}</dt>
                  <dd>{minutes(a.sleep)}</dd>
                </div>
                <div>
                  <dt>{t("summary.bedtime")}</dt>
                  <dd>{clock(a.bedtime)}</dd>
                </div>
                <div>
                  <dt>{t("summary.wake")}</dt>
                  <dd>{clock(a.wake)}</dd>
                </div>
                {a.restPerDay !== null && (
                  <div>
                    <dt>{t("summary.rest")}</dt>
                    <dd>{minutes(a.restPerDay)}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section aria-labelledby="summary-meals">
              <h2 id="summary-meals">{t("summary.meals")}</h2>
              <table className="report__table">
                <thead>
                  <tr>
                    <th scope="col">{t("export.columns.slot")}</th>
                    <th scope="col">{t("summary.eaten")}</th>
                    <th scope="col">{t("summary.amount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((s) => {
                    const m = a.meals.get(s.key)!;
                    return (
                      <tr key={s.key}>
                        <th scope="row">{slotName(t, s).replaceAll("­", "")}</th>
                        <td className="tabular-nums">
                          {t("summary.ofDays", { n: m.days, count: a.days })}
                        </td>
                        <td>
                          {m.amount === null ? "–" : t(`fields.amount.${Math.round(m.amount)}`)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <dl className="report__stats">
                <div>
                  <dt>{t("summary.snacks")}</dt>
                  <dd>{number(a.snacksPerWeek)}</dd>
                </div>
                <div>
                  <dt>{t("summary.sweets")}</dt>
                  <dd>{number(a.sweetsPerWeek)}</dd>
                </div>
              </dl>
            </section>

            <section aria-labelledby="summary-day">
              <h2 id="summary-day">{t("summary.activities")}</h2>
              <dl className="report__stats">
                <div>
                  <dt>{t("summary.activity")}</dt>
                  <dd>{minutes(a.activityPerDay)}</dd>
                </div>
                <div>
                  <dt>{t("summary.outdoor")}</dt>
                  <dd>{minutes(a.outdoorPerDay)}</dd>
                </div>
                <div>
                  <dt>{t("summary.screen")}</dt>
                  <dd>{minutes(a.screenPerDay)}</dd>
                </div>
                {enabled("mood") && a.mood !== null && (
                  <div>
                    <dt>{t("summary.mood")}</dt>
                    <dd>{t(`fields.moodScale.${Math.round(a.mood)}`)}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section aria-labelledby="summary-findings">
              <h2 id="summary-findings">{t("summary.findings")}</h2>
              {summary.found.length ? (
                <ul className="report__findings">
                  {summary.found.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              ) : (
                <p>{t("summary.noFindings")}</p>
              )}
            </section>
          </>
        )}
        <footer className="report__foot">
          {t("summary.footer", {
            family: family.data.name,
            date: `${date(summary.made.date)} ${hhmm(summary.made.minutes)}`,
          })}
        </footer>
      </article>
    </main>
  );
}
