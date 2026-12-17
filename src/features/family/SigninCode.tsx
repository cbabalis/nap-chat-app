// An 8-digit code that signs a device in, shown once.
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../../lib/api";

export function SigninCode({ label, path }: { label: string; path: string }) {
  const { t } = useTranslation();
  const make = useMutation({ mutationFn: () => api<{ code: string }>("POST", path) });
  return (
    <>
      <button
        type="button"
        className="btn btn--secondary"
        disabled={make.isPending}
        onClick={() => make.mutate()}
      >
        {label}
      </button>
      {make.data && (
        <div className="card" role="status">
          <span>
            <strong className="code">{make.data.code.replace(/(\d{4})/, "$1 ")}</strong>
            <br />
            <span className="meta">{t("me.codeHint")}</span>
          </span>
        </div>
      )}
      {make.isError && (
        <p className="error" role="alert">
          {make.error instanceof ApiError && make.error.message === "other_families"
            ? t("member.otherFamilies")
            : t("app.error")}
        </p>
      )}
    </>
  );
}
