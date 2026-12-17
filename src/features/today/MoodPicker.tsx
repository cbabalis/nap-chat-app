// The five faces of the mood tile (docs/spec/05): choosing one is what saves.
import { useTranslation } from "react-i18next";

const FACES = ["😢", "🙁", "😐", "🙂", "😄"];

/** Buttons, not radios: moving through them with the keyboard must not save. */
export function MoodPicker({ onPick }: { onPick: (score: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className="moods" role="group" aria-label={t("fields.mood")}>
      {[4, 3, 2, 1, 0].map((n) => (
        <button key={n} type="button" className="moods__face" onClick={() => onPick(n)}>
          <span aria-hidden="true">{FACES[n]}</span>
          {t(`fields.moodScale.${n}`)}
        </button>
      ))}
    </div>
  );
}
