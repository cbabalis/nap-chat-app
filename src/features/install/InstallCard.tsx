// A reminder on Today until the app is installed or the card is put away for a fortnight.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { isStandalone } from "../../lib/platform";

const KEY = "cm.installDismissed";
const QUIET_MS = 14 * 86_400_000;

export function InstallCard({ now }: { now: number }) {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(() => Number(localStorage.getItem(KEY) ?? 0));
  if (isStandalone() || now - dismissed < QUIET_MS) return null;
  return (
    <aside className="card install" aria-label={t("install.title")}>
      <Link to="/install">
        <span className="install__icon">
          <Icon name="home" />
        </span>
        {t("install.title")}
      </Link>
      <button
        type="button"
        className="btn btn--text"
        onClick={() => {
          localStorage.setItem(KEY, String(Date.now()));
          setDismissed(Date.now());
        }}
      >
        {t("app.later")}
      </button>
    </aside>
  );
}
