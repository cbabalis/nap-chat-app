// A child's settings (docs/spec/07): profile, school, what is logged, archive and delete.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ChildTrackersInput, UpdateChild } from "../../../../shared/schemas.ts";
import { withAllTrackers } from "../../../../shared/trackers.ts";
import { Avatar } from "../../../components/Avatar";
import { ConfirmSheet } from "../../../components/ConfirmSheet";
import { PhotoPicker } from "../../../components/PhotoPicker";
import { LoadError, Loading } from "../../../components/Status";
import { Swatches } from "../../../components/Swatches";
import { api, uploadPhoto } from "../../../lib/api";
import { refreshFamily, useCustomTrackers } from "../../../lib/queries";
import { mealSlots } from "../../today/tiles";
import { ChildForm } from "../ChildForm";
import { useFamilyData } from "../useFamilyData";
import { MealSettings } from "./MealSettings";
import { TrackerSettings } from "./TrackerSettings";

export function ChildScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const { family, children, may } = useFamilyData();
  const [confirm, setConfirm] = useState<"archive" | "delete">();
  const familyId = family.data?.id;
  const customs = useCustomTrackers(familyId);
  const url = `/api/families/${familyId}/children/${id}`;

  const update = useMutation({
    mutationFn: (change: UpdateChild) => api("PATCH", url, change),
    onSuccess: () => refreshFamily(familyId!),
  });
  const trackers = useMutation({
    mutationFn: (list: ChildTrackersInput["trackers"]) =>
      api("PUT", `${url}/trackers`, { trackers: list }),
    onSuccess: () => refreshFamily(familyId!),
  });
  const photo = useMutation({
    mutationFn: async (jpeg: Blob) =>
      api("PATCH", url, { photoId: await uploadPhoto(familyId!, id!, jpeg) }),
    onSuccess: () => refreshFamily(familyId!),
  });

  if (children.isError) return <LoadError retry={() => void children.refetch()} />;
  if (!family.data || !children.data) return <Loading />;
  const child = children.data.find((c) => c.id === id);
  if (!child || !may("manageChildren")) return <Navigate to="/family" replace />;

  // the family's own that are in use; an archived one is not offered
  const own = (customs.data ?? []).filter((x) => !x.archived).map((x) => x.key);
  const shown = withAllTrackers(child.trackers, own);
  const leave = async () => {
    await navigate("/family", { replace: true });
    await refreshFamily(familyId!);
  };

  return (
    <div className="page">
      <h1>{child.name}</h1>
      <div className="row row--start">
        <Avatar child={child} familyId={family.data.id} />
        <PhotoPicker label={t("fields.photo")} onPick={(jpeg) => photo.mutate(jpeg)} />
        {child.photoId && (
          <button
            type="button"
            className="btn btn--text"
            onClick={() => update.mutate({ photoId: null })}
          >
            {t("photo.remove")}
          </button>
        )}
      </div>
      <Swatches value={child.color} onChange={(color) => update.mutate({ color })} />
      <Link className="card card--link" to={`/family/children/${child.id}/goals`}>
        {t("care.goals")}
      </Link>

      <ChildForm
        initial={{ name: child.name, birthDate: child.birthDate, school: child.school }}
        submitLabel={t("app.save")}
        disabled={update.isPending}
        onSubmit={(c) => update.mutate(c)}
      >
        {update.isSuccess && <p role="status">{t("app.saved")}</p>}
      </ChildForm>
      {(update.isError || trackers.isError || photo.isError) && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}

      <TrackerSettings
        trackers={shown}
        disabled={trackers.isPending}
        onChange={(list) => trackers.mutate(list)}
      />
      {shown.some((x) => x.key === "meal" && x.enabled) && (
        <MealSettings
          key={child.id}
          initial={mealSlots(child)}
          busy={trackers.isPending}
          // The whole list goes: its order is the order on Today.
          onSave={(slots) =>
            trackers.mutate(
              shown.map((x) => ({
                key: x.key,
                enabled: x.enabled,
                ...(x.key === "meal" ? { slots } : {}),
              })),
            )
          }
        />
      )}

      <button type="button" className="btn btn--secondary" onClick={() => setConfirm("archive")}>
        {t("family.archiveChild")}
      </button>
      {may("deleteChild") && (
        <button type="button" className="btn btn--destructive" onClick={() => setConfirm("delete")}>
          {t("family.deleteChild")}
        </button>
      )}

      {confirm === "archive" && (
        <ConfirmSheet
          title={t("family.archiveChild")}
          action={t("family.archiveChild")}
          run={async () => {
            await api("PATCH", url, { archived: true });
            await leave();
          }}
          onClose={() => setConfirm(undefined)}
        >
          <p>{t("child.archiveExplain")}</p>
        </ConfirmSheet>
      )}
      {confirm === "delete" && (
        <ConfirmSheet
          title={t("family.deleteChild")}
          action={t("app.delete")}
          phrase={child.name}
          run={async (typed) => {
            await api("DELETE", url, { confirm: typed });
            await leave();
          }}
          onClose={() => setConfirm(undefined)}
        >
          <p>{t("child.deleteExplain", { name: child.name })}</p>
        </ConfirmSheet>
      )}
    </div>
  );
}
