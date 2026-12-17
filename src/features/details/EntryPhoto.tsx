// The photo of an entry: taken offline too, shown from the device until it is sent.
import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import type { Entry } from "../../../shared/entries.ts";
import { PhotoPicker } from "../../components/PhotoPicker";
import { photoUrl } from "../../lib/api";
import type { LocalDb } from "../../sync/db";
import { addPhoto, removeEntryPhoto } from "../../sync/entries";

export function EntryPhoto({
  db,
  entry,
  editable,
}: {
  db: LocalDb;
  entry: Entry;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const waiting = useLiveQuery(() => db.uploads.get(entry.id), [db, entry.id]);
  const stored = entry.photo_id ? photoUrl(entry.family_id, entry.photo_id) : undefined;
  const shown = !!waiting || !!stored;
  /** An address for the waiting blob, taken back when the picture goes. */
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      if (!waiting) {
        img.src = stored!;
        return;
      }
      const url = URL.createObjectURL(waiting.blob);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [waiting, stored],
  );

  return (
    <>
      {shown && <img className="photo" ref={show} alt={t("fields.photo")} />}
      {editable && (
        <div className="row">
          <PhotoPicker label={t("fields.photo")} onPick={(jpeg) => addPhoto(db, entry, jpeg)} />
          {shown && (
            <button
              type="button"
              className="btn btn--text"
              onClick={() => void removeEntryPhoto(db, entry.id)}
            >
              {t("photo.remove")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
