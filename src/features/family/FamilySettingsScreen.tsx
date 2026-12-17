import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { canLeave } from "../../../shared/policy.ts";
import { ConfirmSheet } from "../../components/ConfirmSheet";
import { Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { ExportSheet } from "../export/ExportSheet";
import { FamilyForm } from "./FamilyForm";
import { HistoryList } from "./HistoryList";
import { quitFamily } from "./leaving";
import { useFamilyData } from "./useFamilyData";

export function FamilySettingsScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { me, family, children, members, self, may } = useFamilyData();
  const [sheet, setSheet] = useState<"leave" | "delete" | "export">();
  if (!me || !family.data || !self) return <Loading />;
  const { id, name, timezone } = family.data;

  const quit = async (call: () => Promise<unknown>) => {
    await quitFamily(me.user.id, id, call);
    await navigate("/", { replace: true });
  };

  return (
    <div className="page">
      <h1>{t("family.settings")}</h1>
      {may("editFamily") ? (
        <FamilyForm key={id} family={family.data} />
      ) : (
        <p className="muted">{name}</p>
      )}

      {may("viewHistory") && <HistoryList familyId={id} timezone={timezone} />}

      {canLeave(self) ? (
        <button type="button" className="btn btn--destructive" onClick={() => setSheet("leave")}>
          {t("family.leave")}
        </button>
      ) : (
        <p className="meta">{t("family.ownerCannotLeave")}</p>
      )}
      {may("deleteFamily") && (
        <button type="button" className="btn btn--destructive" onClick={() => setSheet("delete")}>
          {t("family.deleteFamily")}
        </button>
      )}

      {sheet === "leave" && (
        <ConfirmSheet
          title={t("family.leave")}
          action={t("familySettings.leaveAction")}
          run={() => quit(() => api("POST", `/api/families/${id}/leave`))}
          onClose={() => setSheet(undefined)}
        >
          <p>{t("familySettings.leaveExplain", { name })}</p>
        </ConfirmSheet>
      )}
      {sheet === "delete" && (
        <ConfirmSheet
          title={t("family.deleteFamily")}
          action={t("app.delete")}
          phrase={name}
          run={(typed) => quit(() => api("DELETE", `/api/families/${id}`, { confirm: typed }))}
          onClose={() => setSheet(undefined)}
        >
          <p>{t("familySettings.deleteExplain")}</p>
          <button type="button" className="btn btn--secondary" onClick={() => setSheet("export")}>
            {t("family.exportFirst")}
          </button>
        </ConfirmSheet>
      )}
      {sheet === "export" && (
        <ExportSheet
          family={family.data}
          childList={children.data ?? []}
          members={members.data ?? []}
          onClose={() => setSheet("delete")}
        />
      )}
    </div>
  );
}
