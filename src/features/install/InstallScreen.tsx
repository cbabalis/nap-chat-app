// How to put the app on the home screen, by platform (docs/spec/11).
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { install, isStandalone, platform, useCanInstall } from "../../lib/platform";
import { useMe } from "../../lib/queries";
import { SigninCode } from "../family/SigninCode";

export function InstallScreen() {
  const { t } = useTranslation();
  const canInstall = useCanInstall();
  const signedIn = !!useMe().data;
  const where = platform();

  return (
    <main className="page">
      <h1>{t("install.title")}</h1>
      {isStandalone() ? (
        <p>{t("install.done")}</p>
      ) : where === "ios-other" ? (
        <p>{t("install.iosOpenInSafari")}</p>
      ) : where === "ios-safari" ? (
        <>
          <ol className="steps">
            <li>{t("install.iosStep1")}</li>
            <li>{t("install.iosStep2")}</li>
            <li>{t("install.iosStep3")}</li>
            <li>{t("install.iosStep4")}</li>
          </ol>
          {signedIn && <SigninCode label={t("install.makeCode")} path="/api/me/signin-code" />}
        </>
      ) : canInstall ? (
        <button type="button" className="btn" onClick={() => void install()}>
          {t("install.installButton")}
        </button>
      ) : (
        <p>{t("install.fromMenu")}</p>
      )}
      <Link className="btn btn--secondary" to="/">
        {t("app.close")}
      </Link>
    </main>
  );
}
