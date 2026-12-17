// A picture, or an initial on the person's colour.
import type { Child } from "../../shared/api.ts";
import { photoUrl } from "../lib/api";
import { initialColor } from "../lib/color";

export function Initial({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="avatar"
      style={{ background: color, color: initialColor(color) }}
      aria-hidden="true"
    >
      {name.charAt(0).toLocaleUpperCase("el")}
    </span>
  );
}

export function Avatar({ child, familyId }: { child: Child; familyId: string }) {
  return (
    <span
      className="avatar"
      style={{ background: child.color, color: initialColor(child.color) }}
      aria-hidden="true"
    >
      {child.name.charAt(0).toLocaleUpperCase("el")}
      {/* Offline and not cached: the initial underneath is what shows. */}
      {child.photoId && (
        <img
          src={photoUrl(familyId, child.photoId)}
          alt=""
          onError={(e) => (e.currentTarget.style.display = "none")}
          onLoad={(e) => (e.currentTarget.style.display = "")}
        />
      )}
    </span>
  );
}
