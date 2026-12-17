// `?log=snack` from a home-screen shortcut (docs/spec/11). From anywhere else the link only opens
// the sheet, unsaved (SEC-27).
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { isStandalone, shortcutMayLog } from "../../lib/platform";
import type { TodayTile } from "./tiles";

export function LogShortcut({
  tiles,
  onLog,
  onOpen,
}: {
  tiles: TodayTile[];
  /** As if the tile had been tapped. */
  onLog: (tile: TodayTile) => void;
  /** As if the tile had been held. */
  onOpen: (tile: TodayTile) => void;
}) {
  const [params, setParams] = useSearchParams();
  const handled = useRef(false);
  useEffect(() => {
    const wanted = params.get("log");
    if (!wanted || handled.current) return;
    handled.current = true;
    // Taken out of the address first, so a reload does not repeat it.
    setParams({}, { replace: true });
    const tile = tiles.find((x) => x.id === wanted);
    if (!tile) return;
    if (shortcutMayLog(params.get("source"), isStandalone())) onLog(tile);
    else onOpen(tile);
  }, [params, setParams, tiles, onLog, onOpen]);
  return null;
}
