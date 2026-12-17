// Reminders on this device, and what each family may remind me of (M13, docs/spec/11).
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { FamilySummary, ReminderPrefs } from "../../../shared/api.ts";
import { TimeSelect } from "../../components/TimeSelect";
import { api } from "../../lib/api";
import { disablePush, enablePush, pushState, refreshPush, type PushState } from "../../lib/push";
import { queryClient, useReminderPrefs } from "../../lib/queries";

function FamilyReminders({ family, titled }: { family: FamilySummary; titled: boolean }) {
  const { t } = useTranslation();
  const prefs = useReminderPrefs(family.id);
  const key = ["reminders", family.id];
  /** Shown at once (a checkbox must not wait for the server); dropped if the server says no. */
  const [draft, setDraft] = useState<ReminderPrefs>();
  const save = useMutation({
    mutationFn: (next: ReminderPrefs) =>
      api<ReminderPrefs>("PUT", `/api/families/${family.id}/reminders`, next),
    onSuccess: (saved) => queryClient.setQueryData(key, saved),
    onError: () => setDraft(undefined),
  });
  const p = draft ?? prefs.data;
  if (!p) return prefs.isError ? <p className="meta">{t("app.needsConnection")}</p> : null;
  const set = (change: Partial<ReminderPrefs>) => {
    const next = { ...p, ...change };
    setDraft(next);
    save.mutate(next);
  };
  const quiet = p.quietStart !== null && p.quietEnd !== null;

  return (
    <fieldset className="plain">
      {titled && <legend>{t("reminders.forFamily", { name: family.name })}</legend>}
      <label className="check">
        <input
          type="checkbox"
          checked={p.missedMeal}
          onChange={() => set({ missedMeal: !p.missedMeal })}
        />
        {t("reminders.missedMealRule")}
      </label>
      {/* Sleep at home is the parents' and grandparents' to watch, not school's. */}
      {family.role !== "teacher" && (
        <label className="check">
          <input
            type="checkbox"
            checked={p.longSleep}
            onChange={() => set({ longSleep: !p.longSleep })}
          />
          {t("reminders.longSleepRule")}
        </label>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={quiet}
          onChange={() =>
            set(
              quiet
                ? { quietStart: null, quietEnd: null }
                : { quietStart: "21:00", quietEnd: "07:00" },
            )
          }
        />
        {t("reminders.quietOn")}
      </label>
      {quiet && (
        <div className="row">
          <TimeSelect
            label={t("onboarding.from")}
            value={p.quietStart!}
            onChange={(v) => set({ quietStart: v })}
          />
          <TimeSelect
            label={t("onboarding.to")}
            value={p.quietEnd!}
            onChange={(v) => set({ quietEnd: v })}
          />
        </div>
      )}
      {save.isError && (
        <p className="error" role="alert">
          {t("app.needsConnection")}
        </p>
      )}
    </fieldset>
  );
}

export function Notifications({ userId, families }: { userId: string; families: FamilySummary[] }) {
  const { t } = useTranslation();
  const [state, setState] = useState<PushState>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void pushState(userId).then((s) => {
      if (!live) return;
      setState(s);
      if (s === "on") void refreshPush(userId).catch(() => {});
    });
    return () => {
      live = false;
    };
  }, [userId]);
  const toggle = useMutation({
    mutationFn: async () => {
      setFailed(false);
      if (state === "on") {
        await disablePush();
        return "off" as const;
      }
      return enablePush(userId);
    },
    onSuccess: setState,
    onError: () => setFailed(true),
  });
  if (!state) return null;

  return (
    <section className="stack" aria-label={t("reminders.title")}>
      <h2>{t("reminders.title")}</h2>
      {state === "unsupported" && <p className="meta">{t("reminders.unsupported")}</p>}
      {state === "install-first" && <p className="meta">{t("reminders.installFirst")}</p>}
      {state === "denied" && <p className="meta">{t("reminders.denied")}</p>}
      {(state === "on" || state === "off") && (
        <>
          <p className="meta" role="status">
            {t(state === "on" ? "reminders.on" : "reminders.off")}
          </p>
          <button
            type="button"
            className={state === "on" ? "btn btn--secondary" : "btn"}
            disabled={toggle.isPending}
            onClick={() => toggle.mutate()}
          >
            {t(state === "on" ? "reminders.disable" : "reminders.enable")}
          </button>
        </>
      )}
      {failed && (
        <p className="error" role="alert">
          {t("reminders.failed")}
        </p>
      )}
      {state === "on" &&
        families.map((f) => <FamilyReminders key={f.id} family={f} titled={families.length > 1} />)}
    </section>
  );
}
