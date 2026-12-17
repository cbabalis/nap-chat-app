// Which child is being looked at, shared by every screen until the app is closed.
import { useSyncExternalStore } from "react";

let picked: string | undefined;
const listeners = new Set<() => void>();

export function pickChild(id: string): void {
  picked = id;
  for (const listener of listeners) listener();
}

export const usePickedChild = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => picked,
  );
