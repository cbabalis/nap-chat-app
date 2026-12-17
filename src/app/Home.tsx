import { Navigate } from "react-router-dom";
import { TodayScreen } from "../features/today/TodayScreen";
import { useFamily, useMe } from "../lib/queries";

/** A specialist has no day to log: their home is the children they follow (docs/spec/16). */
export function Home() {
  const me = useMe().data;
  const family = useFamily(me?.lastFamilyId);
  if (family.data?.role === "specialist") return <Navigate to="/care" replace />;
  return <TodayScreen />;
}
