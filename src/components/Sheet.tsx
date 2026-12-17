import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** How far the handle must be pulled down to close. */
const DRAG_CLOSE_PX = 60;

function outside(dialog: HTMLElement, e: { clientX: number; clientY: number }): boolean {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * Bottom sheet on a native modal <dialog>, which traps focus. Closes on a tap outside, a pull on
 * the handle, or Escape. The sheet itself takes the focus, so no keyboard pops up over it.
 */
export function Sheet({
  title,
  onClose,
  children,
  header,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Replaces the default heading. */
  header?: ReactNode;
  /** Replaces the default close button. */
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  // A tap outside starts and ends outside: not a press that opened the sheet, or a drag out of it.
  const pressedOutside = useRef(false);
  const dragFrom = useRef<number>(undefined);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.focus();
    }
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      tabIndex={-1}
      aria-label={title}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === ref.current && outside(e.currentTarget, e);
      }}
      onClick={(e) => {
        if (pressedOutside.current && outside(e.currentTarget, e)) onClose();
        pressedOutside.current = false;
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="sheet__grab"
        aria-hidden="true"
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
          dragFrom.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={(e) => {
          if (dragFrom.current !== undefined && e.clientY - dragFrom.current > DRAG_CLOSE_PX) {
            onClose();
          }
          dragFrom.current = undefined;
        }}
      />
      <div className="stack">
        {header ?? <h2>{title}</h2>}
        {children}
        {footer ?? (
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            {t("app.close")}
          </button>
        )}
      </div>
    </dialog>
  );
}
