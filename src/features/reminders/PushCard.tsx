// The one offer of reminders on Today, after 3 days of use (docs/spec/11). The browser is asked
// only after "Ναι"; either answer puts the card away for good (/me keeps the switch).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { enablePush, pushState } from "../../lib/push";
import { readyToAsk, withDay } from "./daysOfUse";

const DAYS = "cm.usedDays";
const ASKED = "cm.pushAsked";

function seenDays(): unknown {
  try {
    return JSON.parse(localStorage.getItem(DAYS) ?? "null");
  } catch {
    return null;
  }
}

export function PushCard({ userId, today }: { userId: string; today: string }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(ASKED)) return;
    const days = withDay(seenDays(), today);
    localStorage.setItem(DAYS, JSON.stringify(days));
    if (!readyToAsk(days)) return;
    let live = true;
    void pushState(userId).then((s) => {
      if (live && s === "off" && Notification.permission === "default") setShow(true);
    });
    return () => {
      live = false;
    };
  }, [userId, today]);

  if (!show) return null;
  const done = () => {
    localStorage.setItem(ASKED, "1");
    setShow(false);
  };
  async function yes() {
    setBusy(true);
    setFailed(false);
    try {
      await enablePush(userId);
      done();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="card stack" aria-label={t("reminders.title")}>
      <p>{t("reminders.askCard")}</p>
      {failed && (
        <p className="error" role="alert">
          {t("reminders.failed")}
        </p>
      )}
      <div className="row row--start">
        <button type="button" className="btn" disabled={busy} onClick={() => void yes()}>
          {t("reminders.yes")}
        </button>
        <button type="button" className="btn btn--text" disabled={busy} onClick={done}>
          {t("reminders.notNow")}
        </button>
      </div>
    </aside>
  );
}
