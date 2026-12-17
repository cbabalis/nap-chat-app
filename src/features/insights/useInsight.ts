// The engine's answer for a question: from the Web Worker where there is one, else right here.
import { useEffect, useRef, useState } from "react";
import { runQuery, type EngineInput, type InsightResult } from "./engine";

let next = 0;

export function useInsight(input: EngineInput | null): InsightResult | undefined {
  const [result, setResult] = useState<InsightResult>();
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    if (typeof Worker === "undefined") return;
    const w = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, []);

  useEffect(() => {
    if (!input) return;
    const w = worker.current;
    if (!w) {
      setResult(runQuery(input));
      return;
    }
    const id = ++next;
    // Only the answer to the latest question counts.
    const on = (e: MessageEvent<{ id: number; result: InsightResult }>) => {
      if (e.data.id === id) setResult(e.data.result);
    };
    w.addEventListener("message", on);
    w.postMessage({ id, input });
    return () => w.removeEventListener("message", on);
  }, [input]);

  return result;
}
