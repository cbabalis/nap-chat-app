// Only where something needs the server: logging works without it (docs/spec/07).
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { useOnline } from "../lib/platform";

export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  const { pathname } = useLocation();
  if (online || !/^\/(family|me)\b/.test(pathname)) return null;
  return (
    <p className="banner" role="status">
      {t("app.needsConnection")}
    </p>
  );
}
