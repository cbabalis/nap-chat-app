import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_TRACKERS,
  OPTIONAL_TRACKERS,
  TRACKER_KEYS,
  type TrackerKey,
} from "../../../shared/trackers.ts";
import { Chips } from "../../components/Chips";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/queries";
import { useOnboarding } from "./draft";

const LABEL: Record<TrackerKey, string> = {
  wake: "trackers.wakeName",
  sleep: "trackers.sleep",
  meal: "trackers.mealsFive",
  snack: "trackers.snack",
  activity: "trackers.activity",
  mood: "trackers.mood",
  rest: "trackers.rest",
  toilet: "trackers.toilet",
  teeth: "trackers.teeth",
  health: "trackers.health",
  water: "trackers.water",
};

export function TrackersStep() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { child } = useOnboarding();
  const [chosen, setChosen] = useState<TrackerKey[]>([...DEFAULT_TRACKERS]);

  const create = useMutation({
    mutationFn: () =>
      api("POST", "/api/families", {
        familyName: t("onboarding.familyNameDefault", { name: child!.name }).slice(0, 60),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Athens",
        child,
        trackers: TRACKER_KEYS.filter((k) => chosen.includes(k)),
      }),
    onSuccess: async () => {
      await queryClient.refetchQueries({ queryKey: ["me"] });
      await navigate("/onboarding/invite", { replace: true });
    },
  });

  // Reloaded, or opened directly: step 1's answers are gone.
  if (!child) return <Navigate to="/onboarding/child" replace />;

  const toggle = (k: TrackerKey) =>
    setChosen(chosen.includes(k) ? chosen.filter((x) => x !== k) : [...chosen, k]);
  const group = (legend: string, keys: readonly TrackerKey[]) => (
    <Chips<TrackerKey>
      legend={legend}
      value={chosen}
      onChange={toggle}
      options={keys.map((k) => ({ value: k, label: t(LABEL[k]) }))}
    />
  );

  return (
    <div className="page">
      <p className="meta">{t("onboarding.step", { n: 2 })}</p>
      <h1>{t("onboarding.trackersTitle")}</h1>
      {group(t("onboarding.basics"), DEFAULT_TRACKERS)}
      {group(t("onboarding.recommended"), OPTIONAL_TRACKERS)}
      {create.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
      <button
        type="button"
        className="btn"
        disabled={create.isPending || create.isSuccess}
        onClick={() => create.mutate()}
      >
        {t("app.continue")}
      </button>
    </div>
  );
}
