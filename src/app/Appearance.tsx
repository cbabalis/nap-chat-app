// Theme and simple mode apply to the whole page, so they are set on the root element.
import { useEffect } from "react";
import { themeAt, usePrefs } from "../lib/prefs";
import { useMe } from "../lib/queries";
import { useNow } from "../lib/useNow";

export function Appearance() {
  const { theme } = usePrefs();
  const simple = useMe().data?.user.simpleMode ?? false;
  const hour = new Date(useNow()).getHours();
  const applied = themeAt(theme, hour);

  useEffect(() => {
    const root = document.documentElement;
    if (applied) root.dataset.theme = applied;
    else delete root.dataset.theme;
    root.classList.toggle("simple", simple);
  }, [applied, simple]);
  return null;
}
