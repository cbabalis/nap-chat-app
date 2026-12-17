// One's own account (docs/spec/04).
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ConfirmSheet } from "../../components/ConfirmSheet";
import { Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { queryClient, useMe } from "../../lib/queries";
import { forgetSession } from "../../lib/session";
import { SigninCode } from "../family/SigninCode";
import { Devices } from "./Devices";
import { Notifications } from "./Notifications";
import { Preferences } from "./Preferences";
import { Profile } from "./Profile";

export function MeScreen() {
  const { t } = useTranslation();
  const me = useMe().data;
  const [sheet, setSheet] = useState<"signout" | "everywhere" | "delete">();
  const pick = useMutation({
    mutationFn: (id: string) => api("PATCH", "/api/me", { lastFamilyId: id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
  if (!me) return <Loading />;

  /** A full load, so nothing of this session stays in memory. */
  const end = async (call: () => Promise<unknown>) => {
    await call();
    await forgetSession(me.user.id);
    window.location.assign("/welcome");
  };

  return (
    <div className="page">
      <h1>{t("me.title")}</h1>
      <Profile key={me.user.id} user={me.user} />
      <Preferences simpleMode={me.user.simpleMode} />
      <Notifications userId={me.user.id} families={me.families} />

      {me.families.length > 1 && (
        <section className="stack" aria-label={t("me.families")}>
          <h2>{t("me.families")}</h2>
          <ul className="list">
            {me.families.map((f) => (
              <li key={f.id} className="card">
                <span>{f.name}</span>
                {f.id === me.lastFamilyId ? (
                  <span className="meta">{t("me.current")}</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => pick.mutate(f.id)}
                  >
                    {t("me.switch")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link className="card card--link" to="/install">
        {t("install.title")}
      </Link>
      <SigninCode label={t("me.addDevice")} path="/api/me/signin-code" />
      <Devices />

      <button type="button" className="btn btn--secondary" onClick={() => setSheet("signout")}>
        {t("me.signOut")}
      </button>
      <button type="button" className="btn btn--secondary" onClick={() => setSheet("everywhere")}>
        {t("me.signOutAll")}
      </button>
      <button type="button" className="btn btn--destructive" onClick={() => setSheet("delete")}>
        {t("me.deleteAccount")}
      </button>

      {(sheet === "signout" || sheet === "everywhere") && (
        <ConfirmSheet
          title={t(sheet === "signout" ? "me.signOut" : "me.signOutAll")}
          action={t("me.signOut")}
          run={() =>
            end(() =>
              api("POST", sheet === "signout" ? "/api/auth/signout" : "/api/me/signout-all"),
            )
          }
          onClose={() => setSheet(undefined)}
        >
          <p>{t("me.signOutExplain")}</p>
        </ConfirmSheet>
      )}
      {sheet === "delete" && (
        <ConfirmSheet
          title={t("me.deleteAccount")}
          action={t("app.delete")}
          phrase={me.user.displayName}
          run={() => end(() => api("DELETE", "/api/me"))}
          errorText={(code) => (code === "transfer_first" ? t("me.transferFirst") : undefined)}
          onClose={() => setSheet(undefined)}
        >
          <p>{t("me.deleteExplain")}</p>
        </ConfirmSheet>
      )}
    </div>
  );
}
