import { useEffect, useRef, useState } from "react";

const VISIBLE_MS = 5000;

export interface ToastAction {
  label: string;
  run: () => void;
}

/** One at a time: give it a `key` per message so a new one restarts the clock. */
export function Toast({
  message,
  actions,
  onExpire,
}: {
  message: string;
  actions: ToastAction[];
  onExpire: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  });
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => expire.current(), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [paused]);

  return (
    <div
      className="toast"
      role="status"
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerCancel={() => setPaused(false)}
    >
      <span>{message}</span>
      <span className="toast__actions">
        {actions.map((a) => (
          <button key={a.label} type="button" onClick={a.run}>
            {a.label}
          </button>
        ))}
      </span>
    </div>
  );
}
