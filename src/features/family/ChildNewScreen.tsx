import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ChildInput } from "../../../shared/schemas.ts";
import { Loading } from "../../components/Status";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";
import { ChildForm } from "./ChildForm";
import { useFamilyData } from "./useFamilyData";

export function ChildNewScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { family } = useFamilyData();
  const familyId = family.data?.id;
  const add = useMutation({
    mutationFn: (child: ChildInput) =>
      api<{ id: string }>("POST", `/api/families/${familyId}/children`, child),
    onSuccess: async ({ id }) => {
      await refreshFamily(familyId!);
      await navigate(`/family/children/${id}`, { replace: true });
    },
  });
  if (!familyId) return <Loading />;
  return (
    <div className="page">
      <h1>{t("child.new")}</h1>
      <ChildForm
        submitLabel={t("app.save")}
        disabled={add.isPending}
        onSubmit={(c) => add.mutate(c)}
      >
        {add.isError && (
          <p className="error" role="alert">
            {t("app.error")}
          </p>
        )}
      </ChildForm>
    </div>
  );
}
