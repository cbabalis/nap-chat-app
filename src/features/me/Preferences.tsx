// Language, theme, simple mode and how logging behaves.
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Chips } from "../../components/Chips";
import { LANGUAGE_KEY } from "../../i18n";
import { api } from "../../lib/api";
import { setPrefs, usePrefs, type Theme } from "../../lib/prefs";
import { queryClient } from "../../lib/queries";

export function Preferences({ simpleMode }: { simpleMode: boolean }) {
  const { t, i18n } = useTranslation();
  const prefs = usePrefs();
  const simple = useMutation({
    mutationFn: (value: boolean) => api("PATCH", "/api/me", { simpleMode: value }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
  function setLanguage(language: "el" | "en") {
    localStorage.setItem(LANGUAGE_KEY, language);
    document.documentElement.lang = language;
    void i18n.changeLanguage(language);
  }
  return (
    <section className="stack" aria-label={t("me.preferences")}>
      <h2>{t("me.preferences")}</h2>
      <Chips<"el" | "en">
        legend={t("me.language")}
        value={i18n.language === "en" ? "en" : "el"}
        onChange={setLanguage}
        options={[
          { value: "el", label: "Ελληνικά" },
          { value: "en", label: "English" },
        ]}
      />
      <Chips<Theme>
        legend={t("me.theme")}
        value={prefs.theme}
        onChange={(theme) => setPrefs({ theme })}
        options={(["auto", "light", "dark"] as const).map((v) => ({
          value: v,
          label: t(`me.themes.${v}`),
        }))}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={prefs.autoDetails}
          onChange={() => setPrefs({ autoDetails: !prefs.autoDetails })}
        />
        {t("me.autoDetails")}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={simpleMode}
          disabled={simple.isPending}
          onChange={() => simple.mutate(!simpleMode)}
        />
        {t("me.simpleMode")}
      </label>
      {simple.isError && (
        <p className="error" role="alert">
          {t("app.needsConnection")}
        </p>
      )}
    </section>
  );
}
