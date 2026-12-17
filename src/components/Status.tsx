import { useTranslation } from "react-i18next";

export function Loading() {
  const { t } = useTranslation();
  return (
    <div className="page" role="status" aria-label={t("app.loading")}>
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}

export function LoadError({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="page">
      <p className="error" role="alert">
        {t("app.error")}
      </p>
      <button type="button" className="btn" onClick={retry}>
        {t("app.retry")}
      </button>
    </div>
  );
}
