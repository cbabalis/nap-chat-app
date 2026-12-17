// "Are you sure?" for what cannot be taken back. With `phrase`, the person types the name first.
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ApiError } from "../lib/api";
import { Sheet } from "./Sheet";

export function ConfirmSheet({
  title,
  action,
  phrase,
  children,
  run,
  errorText,
  onClose,
}: {
  title: string;
  action: string;
  phrase?: string;
  children?: ReactNode;
  run: (typed: string) => Promise<unknown>;
  /** A clearer message for a refusal this action can expect. */
  errorText?: (code: string) => string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const go = useMutation({ mutationFn: () => run(typed.trim()) });
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <div className="row">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            {t("app.cancel")}
          </button>
          <button
            type="button"
            className="btn btn--destructive"
            disabled={go.isPending || (!!phrase && typed.trim() !== phrase)}
            onClick={() => go.mutate()}
          >
            {action}
          </button>
        </div>
      }
    >
      {children}
      {phrase && (
        <label className="field">
          {t("family.typeToConfirm", { name: phrase })}
          <input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
      )}
      {go.isError && (
        <p className="error" role="alert">
          {(go.error instanceof ApiError && errorText?.(go.error.message)) || t("app.error")}
        </p>
      )}
    </Sheet>
  );
}
