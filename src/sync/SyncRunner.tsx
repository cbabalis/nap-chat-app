// Runs sync for whoever is signed in, on every screen, and says so if access was taken away.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Sheet } from "../components/Sheet";
import { queryClient, useMe } from "../lib/queries";
import { leftOnPurpose } from "../features/family/leaving";
import { localDb } from "./db";
import { createSync } from "./engine";

export function SyncRunner() {
  const { t } = useTranslation();
  const me = useMe().data;
  const userId = me?.user.id;
  const families = me?.families.map((f) => f.id).join();
  const [lost, setLost] = useState<number>();

  useEffect(() => {
    if (!userId || families === undefined) return;
    const refreshMe = () => void queryClient.invalidateQueries({ queryKey: ["me"] });
    return createSync({
      db: localDb(userId),
      families: families ? families.split(",") : [],
      onGone: (familyId, n) => {
        // Two runs can both find out; only the first still has anything to count.
        if (!leftOnPurpose.has(familyId)) setLost((before) => (before ?? 0) + n);
        refreshMe();
      },
      onFamily: (familyId) => {
        void queryClient.invalidateQueries({ queryKey: ["family", familyId] });
        refreshMe();
      },
      onPresence: (familyId) =>
        void queryClient.invalidateQueries({ queryKey: ["presence", familyId] }),
      onSignedOut: refreshMe,
    }).start();
  }, [userId, families]);

  if (lost === undefined) return null;
  return (
    <Sheet title={t("family.noAccess")} onClose={() => setLost(undefined)}>
      {lost > 0 && <p>{t("sync.lost", { count: lost })}</p>}
    </Sheet>
  );
}
