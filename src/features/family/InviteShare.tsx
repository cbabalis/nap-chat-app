import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** The link is only known right after creation: the server keeps just its hash. */
export function InviteShare({
  url,
  role,
  childName,
}: {
  url: string;
  role: string;
  childName: string;
}) {
  const { t } = useTranslation();
  const [qr, setQr] = useState<string>();
  const [copied, setCopied] = useState(false);
  const message = t("family.inviteMessage", { name: childName, url });

  useEffect(() => {
    // Loaded only when someone actually invites.
    void import("qrcode")
      .then((m) => m.default.toDataURL(url, { width: 440, margin: 2 }))
      .then(setQr);
  }, [url]);

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }

  return (
    <div className="stack">
      {qr && <img className="qr" src={qr} alt={t("family.qrAlt")} />}
      <p className="meta">{t("family.scanToJoin", { role: t(`family.roles.${role}`) })}</p>
      <label className="field">
        {t("family.link")}
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
      </label>
      {"share" in navigator && (
        <button
          type="button"
          className="btn"
          // Rejects when the person closes the share sheet, which is fine.
          onClick={() => void navigator.share({ text: message }).catch(() => {})}
        >
          {t("family.share")}
        </button>
      )}
      <button type="button" className="btn btn--secondary" onClick={() => void copy()}>
        {t(copied ? "family.copied" : "family.copyLink")}
      </button>
      <p className="meta">{t("family.linkOnce")}</p>
    </div>
  );
}
