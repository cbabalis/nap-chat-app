// Name and colour.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Me } from "../../../shared/api.ts";
import { Swatches } from "../../components/Swatches";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/queries";

export function Profile({ user }: { user: Me["user"] }) {
  const { t } = useTranslation();
  const [name, setName] = useState(user.displayName);
  const [color, setColor] = useState(user.color);
  const save = useMutation({
    mutationFn: () => api("PATCH", "/api/me", { displayName: name.trim(), color }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["me"] }),
        queryClient.invalidateQueries({ queryKey: ["family"] }),
      ]),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("onboarding.childName")}
        <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Swatches value={color} onChange={setColor} />
      {save.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
      {save.isSuccess && <p role="status">{t("app.saved")}</p>}
      <button className="btn" disabled={!name.trim() || save.isPending}>
        {t("app.save")}
      </button>
    </form>
  );
}
