import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { safeRedirect } from "../../../shared/redirect.ts";
import { DayArt } from "../../components/Art";
import { LoadError, Loading } from "../../components/Status";
import { useMe } from "../../lib/queries";

export function WelcomeScreen() {
  const { t } = useTranslation();
  const me = useMe();
  const [params] = useSearchParams();
  const redirect = safeRedirect(params.get("redirect"));

  if (me.isPending) return <Loading />;
  if (me.data === undefined) return <LoadError retry={() => void me.refetch()} />;
  if (me.data && me.data.families.length > 0) return <Navigate to={redirect} replace />;

  return (
    <main className="page welcome">
      <DayArt />
      <h1>{t("auth.welcomeTitle")}</h1>
      <p className="muted">{t("auth.welcomeBody")}</p>
      {me.data ? (
        <>
          <Link className="btn" to="/onboarding/child">
            {t("auth.createFamily")}
          </Link>
          <p className="meta">{t("auth.existingFamilyHint")}</p>
        </>
      ) : (
        <>
          <p>{t("auth.needLink")}</p>
          <Link className="btn" to={`/signin?redirect=${encodeURIComponent(redirect)}`}>
            {t("auth.haveCode")}
          </Link>
        </>
      )}
    </main>
  );
}
