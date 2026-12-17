import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChildForm } from "../family/ChildForm";
import { useOnboarding } from "./draft";

export function ChildStep() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { child, setChild } = useOnboarding();

  return (
    <div className="page">
      <p className="meta">{t("onboarding.step", { n: 1 })}</p>
      <h1>{t("onboarding.childTitle")}</h1>
      <ChildForm
        initial={child}
        submitLabel={t("app.continue")}
        onSubmit={(next) => {
          setChild(next);
          void navigate("/onboarding/trackers");
        }}
      />
    </div>
  );
}
