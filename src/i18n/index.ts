import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import el from "./el.json";
import en from "./en.json";

export const LANGUAGE_KEY = "cm.language";
function savedLanguage(): "el" | "en" {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === "en" ? "en" : "el";
  } catch {
    return "el";
  }
}
document.documentElement.lang = savedLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    el: { translation: el },
    en: { translation: en },
  },
  lng: savedLanguage(),
  fallbackLng: "el",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
