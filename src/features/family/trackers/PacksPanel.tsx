// Observation packs (docs/spec/16, M17): a parent turns a set of trackers on for the therapy's work.
// Turning one off puts its trackers away; what was logged stays.
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { CustomTracker } from "../../../../shared/custom.ts";
import { PACK_TRACKERS, PACKS, type Pack } from "../../../../shared/packs.ts";
import { api } from "../../../lib/api";
import { refreshFamily } from "../../../lib/queries";

export function PacksPanel({
  familyId,
  trackers,
}: {
  familyId: string;
  trackers: CustomTracker[];
}) {
  const { t } = useTranslation();
  const toggle = useMutation({
    mutationFn: (v: { pack: Pack; enabled: boolean }) =>
      api("PUT", `/api/families/${familyId}/packs/${v.pack}`, { enabled: v.enabled }),
    onSettled: () => refreshFamily(familyId),
  });
  const on = (pack: Pack) => trackers.some((x) => x.pack === pack && !x.archived);
  return (
    <section className="stack" aria-label={t("packs.title")}>
      <h2>{t("packs.title")}</h2>
      <p className="muted">{t("packs.intro")}</p>
      <ul className="list">
        {PACKS.map((pack) => (
          <li key={pack}>
            <div className="card" style={{ width: "100%", display: "block" }}>
              <strong>{t(`packs.${pack}.name`)}</strong>
              <p className="meta">{PACK_TRACKERS[pack].map((x) => x.label).join(" · ")}</p>
              <button
                type="button"
                className="btn btn--secondary"
                aria-pressed={on(pack)}
                disabled={toggle.isPending}
                onClick={() => toggle.mutate({ pack, enabled: !on(pack) })}
              >
                {t(on(pack) ? "packs.turnOff" : "packs.turnOn", {
                  name: t(`packs.${pack}.name`),
                })}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {toggle.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
    </section>
  );
}
