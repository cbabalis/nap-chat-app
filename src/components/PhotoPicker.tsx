// A button that asks for a picture and hands over the JPEG made from it.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toJpeg } from "../lib/photo";

export function PhotoPicker({
  label,
  onPick,
}: {
  label: string;
  onPick: (jpeg: Blob) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <label className="btn btn--secondary">
        {label}
        <input
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setFailed(false);
            void toJpeg(file)
              .then(onPick)
              .catch(() => setFailed(true));
          }}
        />
      </label>
      {failed && (
        <p className="error" role="alert">
          {t("photo.failed")}
        </p>
      )}
    </>
  );
}
