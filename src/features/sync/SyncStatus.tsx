// Says when something has not reached the family: late, or turned down (docs/spec/06).
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import type { LocalDb } from "../../sync/db";

const LATE_MS = 2 * 60_000;

export function SyncStatus({ db, now }: { db: LocalDb; now: number }) {
  const { t } = useTranslation();
  const oldest = useLiveQuery(async () => (await db.outbox.orderBy("seq").first()) ?? null, [db]);
  const rejected = useLiveQuery(
    () => db.entries.where("sync_state").equals("rejected").primaryKeys(),
    [db],
  );
  return (
    <>
      {oldest && now - Date.parse(oldest.created_at) > LATE_MS && (
        <p className="unsynced meta" role="status">
          {t("app.notSynced")}
        </p>
      )}
      {!!rejected?.length && (
        <div className="error" role="alert">
          <p>{t("sync.rejected", { count: rejected.length })}</p>
          <button
            type="button"
            className="btn btn--destructive"
            onClick={() => void db.entries.bulkDelete(rejected)}
          >
            {t("app.delete")}
          </button>
        </div>
      )}
    </>
  );
}
