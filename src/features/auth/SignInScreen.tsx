import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { safeRedirect } from "../../../shared/redirect.ts";
import { api, ApiError } from "../../lib/api";
import { queryClient } from "../../lib/queries";

export function SignInScreen() {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const digits = code.replace(/\s/g, "");

  const signIn = useMutation({
    mutationFn: () => api("POST", "/api/auth/signin-code", { code: digits }),
    onSuccess: async () => {
      await queryClient.resetQueries();
      await navigate(safeRedirect(params.get("redirect")), { replace: true });
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    signIn.mutate();
  }

  const error = signIn.error instanceof ApiError ? signIn.error : null;
  return (
    <main className="page">
      <h1>{t("auth.signIn")}</h1>
      <p className="muted">{t("auth.codeHint")}</p>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t("auth.codeLabel")}
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {signIn.isError && (
          <p className="error" role="alert">
            {t(
              error?.status === 410
                ? "auth.wrongCode"
                : error?.status === 429
                  ? "auth.tooMany"
                  : "app.error",
            )}
          </p>
        )}
        <button className="btn" disabled={!/^\d{8}$/.test(digits) || signIn.isPending}>
          {t("auth.signInButton")}
        </button>
      </form>
    </main>
  );
}
