// The design system's own colours to pick from (docs/spec/08); no free colour picker.
import { useTranslation } from "react-i18next";

const COLORS = ["#ffc531", "#ff6b4a", "#2747b8", "#2fa84f", "#6a5ae0", "#e5559a", "#2e96f0"];

export function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="swatches">
      <legend>{t("me.colour")}</legend>
      {COLORS.map((c, i) => (
        <input
          key={c}
          type="radio"
          name="colour"
          aria-label={t("me.colourN", { n: i + 1 })}
          style={{ background: c }}
          checked={value === c}
          onChange={() => onChange(c)}
        />
      ))}
    </fieldset>
  );
}
