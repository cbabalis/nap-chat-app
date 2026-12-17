// Title, time and the two things that act on the whole entry: undo and rename.
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ACTIVITY_NAME_MAX, type RenamePlan } from "../../../shared/activities.ts";

export interface Renaming {
  /** The activity's name now. */
  name: string;
  plan: (next: string) => Promise<RenamePlan>;
  apply: (plan: RenamePlan) => Promise<void>;
}

export function DetailsHeader({
  title,
  time,
  saved,
  onUndo,
  renaming,
}: {
  title: string;
  time: string;
  saved: boolean;
  /** Only for an entry saved by the tap that opened the sheet. */
  onUndo?: () => void;
  /** Only for someone who may rename, on an entry with an own activity. */
  renaming?: Renaming;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState<string>();
  const [clash, setClash] = useState<RenamePlan>();
  const editing = text !== undefined && !!renaming;

  function stop() {
    setText(undefined);
    setClash(undefined);
  }
  async function apply(plan: RenamePlan) {
    await renaming!.apply(plan);
    stop();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const plan = await renaming!.plan(text!);
    if (plan.kind === "rename") await apply(plan);
    else if (plan.kind === "none") stop();
    else setClash(plan);
  }

  return (
    <header className="sheet__header">
      {editing ? (
        <form className="addrow" onSubmit={(e) => void submit(e)}>
          <input
            aria-label={t("activities.rename")}
            enterKeyHint="done"
            // Asked for by tapping "rename", so the keyboard is wanted here.
            autoFocus
            maxLength={ACTIVITY_NAME_MAX}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setClash(undefined);
            }}
            onKeyDown={(e) => {
              // Escape leaves the text field, not the whole sheet.
              if (e.key === "Escape") {
                e.preventDefault();
                stop();
              }
            }}
          />
          <button type="button" className="btn btn--text" onClick={stop}>
            {t("app.cancel")}
          </button>
        </form>
      ) : (
        <h2>{title}</h2>
      )}

      {clash?.kind === "builtin" && (
        <p className="error" role="alert">
          {t("activities.exists")}
        </p>
      )}
      {clash?.kind === "merge" && (
        <div className="error" role="alert">
          <p>{t("activities.mergeQuestion", { name: clash.custom.label })}</p>
          <button type="button" className="btn btn--secondary" onClick={() => void apply(clash)}>
            {t("activities.merge")}
          </button>
        </div>
      )}

      <div className="sheet__meta">
        <span className="meta">
          {time}
          {saved && ` · ${t("app.saved")}`}
        </span>
        <span>
          {renaming && !editing && (
            <button type="button" className="btn btn--text" onClick={() => setText(renaming.name)}>
              {t("activities.rename")}
            </button>
          )}
          {onUndo && (
            <button type="button" className="btn btn--text" onClick={onUndo}>
              {t("app.undo")}
            </button>
          )}
        </span>
      </div>
    </header>
  );
}
