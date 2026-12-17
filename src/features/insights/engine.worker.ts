// Runs the engine off the main thread, so a long period never makes a tap wait (docs/spec/10).
import { runQuery, type EngineInput } from "./engine";

self.onmessage = (e: MessageEvent<{ id: number; input: EngineInput }>) => {
  self.postMessage({ id: e.data.id, result: runQuery(e.data.input) });
};
