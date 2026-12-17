// The stopwatch of an activity, inside its details sheet.
import { useState } from "react";
import { useTranslation } from "react-i18next";

export function TimerControl({
  running,
  other,
  onStart,
  onStop,
}: {
  running: boolean;
  /** The name of another activity whose stopwatch is running for this child. */
  other?: string;
  onStart: () => void;
  onStop: () => void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);

  if (running) {
    return (
      <button type="button" className="btn btn--secondary" onClick={onStop}>
        {t("timer.stop")}
      </button>
    );
  }
  if (asking && other) {
    return (
      <div className="error" role="alert">
        <p>{t("timer.other", { name: other })}</p>
        <button type="button" className="btn btn--secondary" onClick={onStart}>
          {t("timer.stopOther")}
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      className="btn btn--secondary"
      onClick={() => (other ? setAsking(true) : onStart())}
    >
      {t("fields.timer")}
    </button>
  );
}
