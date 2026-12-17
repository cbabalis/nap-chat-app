// The signed-in devices, each of which can be signed out.
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { queryClient, useDevices } from "../../lib/queries";

export function Devices() {
  const { t, i18n } = useTranslation();
  const devices = useDevices();
  const out = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/me/devices/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["devices"] }),
  });
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" });
  return (
    <section className="stack" aria-label={t("me.devices")}>
      <h2>{t("me.devices")}</h2>
      {devices.isError && <p className="meta">{t("app.needsConnection")}</p>}
      <ul className="list">
        {devices.data?.map((d) => (
          <li key={d.id} className="card">
            <span>
              {d.device ?? t("me.unknownDevice")}
              <br />
              <span className="meta">
                {d.current ? t("me.thisDevice") : date.format(new Date(d.lastSeenAt))}
                {d.codeFrom && ` · ${t("me.codeFrom", { name: d.codeFrom })}`}
              </span>
            </span>
            {!d.current && (
              <button
                type="button"
                className="btn btn--destructive"
                disabled={out.isPending}
                onClick={() => out.mutate(d.id)}
              >
                {t("me.signOut")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
