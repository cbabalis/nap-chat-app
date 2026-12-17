// Instead of the router's own error page, which shows the error's internals.
import { LoadError } from "../components/Status";

export function RouteError() {
  return <LoadError retry={() => window.location.assign("/")} />;
}
