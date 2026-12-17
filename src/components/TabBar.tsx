import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { can } from "../../shared/policy.ts";
import { useFamily, useMe } from "../lib/queries";
import { Icon } from "./Icon";
import "./TabBar.css";

const SCHOOL = { to: "/school", key: "school", icon: "school" } as const;
const CARE = { to: "/care", key: "care", icon: "heart" } as const;
const ME = { to: "/me", key: "me", icon: "smile" } as const;
const TABS = [
  { to: "/", key: "today", icon: "home" },
  { to: "/day", key: "day", icon: "timeline" },
  { to: "/insights", key: "insights", icon: "bars" },
  { to: "/family", key: "family", icon: "people" },
] as const;

export function TabBar() {
  const { t } = useTranslation();
  const me = useMe().data;
  const family = useFamily(me?.lastFamilyId);
  // docs/spec/07: a grandparent in simple mode gets three tabs.
  const simple = me?.user.simpleMode && family.data?.role === "grandparent";
  // Insights are for owners and parents (docs/spec/04); grandparents in simple mode lose it too.
  const insights =
    !simple &&
    (!family.data || can({ role: family.data.role, childIds: null, grant: null }, "viewInsights"));
  // A teacher's first tab is the class (docs/spec/09).
  const teacher = family.data?.role === "teacher";
  // A specialist follows children (docs/spec/16); someone who is one in another family too gets
  // that tab beside their own.
  const specialist = family.data?.role === "specialist";
  const following = me?.families.some((f) => f.role === "specialist");
  const tabs = specialist
    ? [CARE, ME]
    : [
        ...(following ? [CARE] : []),
        ...(teacher ? [SCHOOL] : []),
        ...(insights ? TABS : TABS.filter((x) => x.key !== "insights")),
      ];
  // the week is the day's other view
  const week = useLocation().pathname.startsWith("/week");

  return (
    <nav className="tab-bar" aria-label={t("app.tabs.today")}>
      {tabs.map(({ to, key, icon }) => (
        <NavLink
          key={key}
          to={to}
          end={to === "/"}
          className={({ isActive }) =>
            `tab-bar__item${isActive || (week && key === "day") ? " tab-bar__item--active" : ""}`
          }
        >
          <span className="tab-bar__icon">
            <Icon name={icon} />
          </span>
          {t(`app.tabs.${key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
