import { useTranslation } from "react-i18next";

export function MoveButtons({
  name,
  first,
  last,
  onMove,
}: {
  name: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  return (
    <span className="moves">
      <button
        type="button"
        className="btn btn--secondary"
        aria-label={t("child.up", { name })}
        disabled={first}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="btn btn--secondary"
        aria-label={t("child.down", { name })}
        disabled={last}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
    </span>
  );
}
