// Sends people who cannot use a screen somewhere they can. Convenience only: the server decides.
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { LoadError, Loading } from "../components/Status";
import { useMe } from "../lib/queries";

export function RequireSession({ family = false }: { family?: boolean }) {
  const me = useMe();
  const { pathname, search } = useLocation();

  if (me.isPending) return <Loading />;
  if (me.data === null) {
    const back = pathname + search;
    const query = back === "/" ? "" : `?redirect=${encodeURIComponent(back)}`;
    return <Navigate to={`/welcome${query}`} replace />;
  }
  if (!me.data) return <LoadError retry={() => void me.refetch()} />;
  if (family && me.data.families.length === 0) return <Navigate to="/welcome" replace />;
  return <Outlet />;
}
