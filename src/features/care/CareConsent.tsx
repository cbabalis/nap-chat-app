// The plain list of what a specialist will see, and the parent's agreement to it (SEC-45).
import { useTranslation } from "react-i18next";
import type { SpecialistGrant, Widening } from "../../../shared/specialist.ts";
import { willSee } from "./scope";

export function CareConsent({
  grant,
  childNames,
  who,
  checked,
  onChange,
  widened = [],
}: {
  grant: SpecialistGrant;
  childNames: string[];
  /** What the family calls them, else their title. */
  who: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** When editing: what is more than before. Nothing listed means no new agreement is needed. */
  widened?: Widening[];
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="care__consent">
      <section className="card care__consent" aria-label={t("care.willSee")}>
        <h3>{t("care.willSee")}</h3>
        <ul>
          {willSee(t, grant, childNames, i18n.language).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      {widened.length > 0 && (
        <p className="meta" role="status">
          {t("care.consentAgain", {
            what: widened.map((w) => t(`care.widen.${w}`)).join(", "),
          })}
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {t("care.consent", { name: who, child: childNames.join(", ") })}
      </label>
    </div>
  );
}
