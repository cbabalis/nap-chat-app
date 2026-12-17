import { useRef, type CSSProperties } from "react";
import { Icon } from "./Icon";

const LONG_PRESS_MS = 450;

export interface TileModel {
  id: string;
  label: string;
  subtitle: string;
  icon: string;
  color: string;
  state: "default" | "suggested" | "done" | "missed";
  /** Spoken after the label, because state is never shown by colour alone. */
  stateLabel: string;
}

/** Tap saves; holding opens the details first. */
export function Tile({
  tile,
  onTap,
  onHold,
}: {
  tile: TileModel;
  onTap: () => void;
  onHold: () => void;
}) {
  const timer = useRef<number>(undefined);
  const held = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const cancel = () => window.clearTimeout(timer.current);

  return (
    <button
      type="button"
      className={`tile tile--${tile.state}`}
      style={{ "--c": tile.color } as CSSProperties}
      aria-label={[tile.label.replaceAll("­", ""), tile.stateLabel, tile.subtitle]
        .filter(Boolean)
        .join(", ")}
      onPointerDown={(e) => {
        held.current = false;
        origin.current = { x: e.clientX, y: e.clientY };
        cancel();
        timer.current = window.setTimeout(() => {
          held.current = true;
          onHold();
        }, LONG_PRESS_MS);
      }}
      onPointerMove={(e) => {
        // A scroll is not a press.
        if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (held.current) held.current = false;
        else onTap();
      }}
    >
      <span className="tile__icon">
        <Icon name={tile.icon} />
      </span>
      <span className="tile__label">{tile.label}</span>
      <small>{tile.subtitle}</small>
    </button>
  );
}
