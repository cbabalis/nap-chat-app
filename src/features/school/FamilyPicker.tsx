// For someone in more than one family (a teacher of two, or a parent who also teaches): which
// family's children are on the screen.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Chips } from "../../components/Chips";
import { api } from "../../lib/api";
import { useMe } from "../../lib/queries";

export function FamilyPicker() {
  const { t } = useTranslation();
  const me = useMe().data;
  const queryClient = useQueryClient();
  const pick = useMutation({
    mutationFn: (id: string) => api("PATCH", "/api/me", { lastFamilyId: id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });
  if (!me || me.families.length < 2) return null;
  return (
    <Chips
      legend={t("school.family")}
      value={me.lastFamilyId ?? ""}
      onChange={(id) => pick.mutate(id)}
      options={me.families.map((f) => ({ value: f.id, label: f.name }))}
    />
  );
}
