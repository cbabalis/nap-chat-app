// The family's own trackers (M14): the list, with a way to make one.
import { Link, Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CUSTOM_LIMITS } from "../../../../shared/custom.ts";
import { Icon } from "../../../components/Icon";
import { LoadError, Loading } from "../../../components/Status";
import { useCustomTrackers } from "../../../lib/queries";
import { useFamilyData } from "../useFamilyData";
import { PacksPanel } from "./PacksPanel";

export function TrackersScreen() {
  const { t } = useTranslation();
  const { family, may } = useFamilyData();
  const customs = useCustomTrackers(family.data?.id);
  if (family.data && !may("manageTrackers")) return <Navigate to="/family" replace />;
  if (customs.isError) return <LoadError retry={() => void customs.refetch()} />;
  if (!customs.data) return <Loading />;
  // a pack's trackers come with the pack, below; they are not edited by hand
  const own = customs.data.filter((x) => !x.pack);
  const inUse = own.filter((x) => !x.archived);
  const away = own.filter((x) => x.archived);
  const row = (x: (typeof inUse)[number]) => (
    <li key={x.id}>
      <Link className="card card--link" to={`/family/trackers/${x.id}`}>
        <span className="trackerdot" style={{ background: `var(--t-${x.color})` }}>
          <Icon name={x.icon} />
        </span>
        <span>
          {x.label}
          <span className="meta">
            {" "}
            ·{" "}
            {x.fields
              .filter((f) => !f.hidden)
              .map((f) => f.label)
              .join(", ")}
          </span>
        </span>
      </Link>
    </li>
  );

  return (
    <div className="page">
      <h1>{t("custom.title")}</h1>
      <p className="muted">{t("custom.intro")}</p>
      {inUse.length === 0 && <p>{t("custom.none")}</p>}
      <ul className="list">{inUse.map(row)}</ul>
      {inUse.length >= CUSTOM_LIMITS.trackers ? (
        <p className="muted">{t("custom.tooMany", { count: CUSTOM_LIMITS.trackers })}</p>
      ) : (
        <Link className="btn" to="/family/trackers/new">
          {t("custom.add")}
        </Link>
      )}
      <PacksPanel familyId={family.data!.id} trackers={customs.data} />
      {away.length > 0 && (
        <section className="stack" aria-label={t("custom.archivedTitle")}>
          <h2>{t("custom.archivedTitle")}</h2>
          <ul className="list">{away.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
