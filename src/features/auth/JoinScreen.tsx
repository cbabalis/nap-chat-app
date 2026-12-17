import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Accepted, InvitePreview } from "../../../shared/api.ts";
import { Loading, LoadError } from "../../components/Status";
import { api, ApiError } from "../../lib/api";
import { forgetSession } from "../../lib/session";
import { queryClient, useMe } from "../../lib/queries";

export function JoinScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The token stays in the fragment: it is only ever sent in a POST body (SEC-12).
  const token = useLocation().hash.slice(1);
  const me = useMe();
  const [name, setName] = useState("");

  const preview = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<InvitePreview>("POST", "/api/invites/preview", { token }),
    // Stays on screen while accepting uses the link up.
    staleTime: Infinity,
  });

  const accept = useMutation({
    mutationFn: () =>
      api<Accepted>("POST", "/api/invites/accept", {
        token,
        ...(me.data ? {} : { name: name.trim() }),
      }),
    onSuccess: async ({ familyId }) => {
      queryClient.removeQueries({ queryKey: ["family"] });
      await queryClient.refetchQueries({ queryKey: ["me"] });
      // A teacher starts on the class (docs/spec/09), a specialist on their children.
      const role = preview.data?.role;
      const home = role === "teacher" ? "/school" : role === "specialist" ? "/care" : "/";
      await navigate(familyId ? home : "/welcome", { replace: true });
    },
  });

  const signOut = useMutation({
    mutationFn: () => api("POST", "/api/auth/signout"),
    onSuccess: async () => {
      await forgetSession(me.data?.user.id);
      queryClient.removeQueries({ queryKey: ["family"] });
      await queryClient.refetchQueries({ queryKey: ["me"] });
    },
  });

  const invalid =
    (preview.error instanceof ApiError && [400, 410].includes(preview.error.status)) ||
    (accept.error instanceof ApiError && accept.error.status === 410);
  if (invalid) {
    return (
      <main className="page">
        <p className="error" role="alert">
          {t("join.invalid")}
        </p>
      </main>
    );
  }
  if (preview.isPending || me.isPending) return <Loading />;
  if (preview.isError) return <LoadError retry={() => void preview.refetch()} />;

  const invite = preview.data;
  function submit(e: FormEvent) {
    e.preventDefault();
    accept.mutate();
  }

  return (
    <main className="page">
      {invite.kind === "new_family" ? (
        <h1>{t("join.newFamilyTitle")}</h1>
      ) : (
        <>
          <h1>{t("join.title", { name: invite.inviterName })}</h1>
          <p>
            {invite.familyName} · {invite.childNames.join(", ")}
          </p>
          <p>{t("join.asRole", { role: t(`family.roles.${invite.role}`) })}</p>
          <p className="muted">
            {t("join.willBeAble")} {t(`join.abilities.${invite.role}`)}
          </p>
        </>
      )}
      <form className="stack" onSubmit={submit}>
        {!me.data && (
          <label className="field">
            {t("auth.yourName")}
            <input
              autoComplete="given-name"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {accept.isError && (
          <p className="error" role="alert">
            {t(
              accept.error instanceof ApiError && accept.error.status === 429
                ? "auth.tooMany"
                : "app.error",
            )}
          </p>
        )}
        <button className="btn" disabled={(!me.data && !name.trim()) || accept.isPending}>
          {t("join.accept")}
        </button>
      </form>
      {me.data && (
        <>
          <p className="meta">{t("join.signedInAs", { name: me.data.user.displayName })}</p>
          <button type="button" className="btn btn--secondary" onClick={() => signOut.mutate()}>
            {t("auth.notYou")}
          </button>
        </>
      )}
    </main>
  );
}
