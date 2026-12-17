import { Outlet } from "react-router-dom";
import { TabBar } from "../components/TabBar";
import { OfflineBanner } from "./OfflineBanner";
import { TimerBar } from "../features/timers/TimerBar";

export function AppLayout() {
  return (
    <>
      <TimerBar />
      <OfflineBanner />
      <main style={{ flex: 1, overflowY: "auto" }}>
        <Outlet />
      </main>
      <TabBar />
    </>
  );
}
