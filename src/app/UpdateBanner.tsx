// A new version is waiting. It takes over only when asked, never in the middle of an entry.
import { useTranslation } from "react-i18next";
import { useRegisterSW } from "virtual:pwa-register/react";

const CHECK_MS = 3_600_000;

export function UpdateBanner() {
  const { t } = useTranslation();
  const {
    needRefresh: [waiting],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // An installed app can stay open for days.
      if (registration) window.setInterval(() => void registration.update(), CHECK_MS);
    },
  });
  if (!waiting) return null;
  return (
    <div className="banner" role="status">
      <span>{t("app.newVersion")}</span>
      <button type="button" className="btn" onClick={() => void updateServiceWorker(true)}>
        {t("app.reload")}
      </button>
    </div>
  );
}
