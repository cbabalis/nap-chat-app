// Whose day this is, with a switch when there is more than one child.
import { useTranslation } from "react-i18next";
import type { Child } from "../../../shared/api.ts";
import { local } from "../../../shared/time.ts";
import { Avatar } from "../../components/Avatar";
import { Chips } from "../../components/Chips";
import { ageOf } from "../../lib/age";
import { useMe } from "../../lib/queries";

interface Props {
  child: Child;
  childList: Child[];
  now: number;
  onPick: (id: string) => void;
}

function Switcher({ child, childList, onPick }: Omit<Props, "now">) {
  const { t } = useTranslation();
  if (childList.length < 2) return null;
  return (
    <Chips
      legend={t("family.children")}
      value={child.id}
      onChange={onPick}
      options={childList.map((c) => ({ value: c.id, label: c.name }))}
    />
  );
}

export function ChildHeader(props: Props) {
  const { t } = useTranslation();
  const familyId = useMe().data?.lastFamilyId;
  const { child, now } = props;
  const age = ageOf(child, now);
  return (
    <>
      <header className="today__child">
        {familyId && <Avatar child={child} familyId={familyId} />}
        <span>{child.name}</span>
        {age !== null && <span className="meta">{t("app.ageYears", { count: age })}</span>}
      </header>
      <Switcher {...props} />
    </>
  );
}

/** The larger header of Today, coloured by the time of day. */
export function ChildHero({
  timezone,
  meals,
  ...props
}: Props & { timezone: string; meals: boolean[] }) {
  const { t, i18n } = useTranslation();
  const familyId = useMe().data?.lastFamilyId;
  const { child, now } = props;
  const age = ageOf(child, now);
  const { minutes } = local(now, timezone);
  const part =
    minutes < 5 * 60 || minutes >= 18 * 60 ? "evening" : minutes < 13 * 60 ? "morning" : "day";
  const date = new Intl.DateTimeFormat(i18n.language, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: timezone,
  }).format(now);
  const done = meals.filter(Boolean).length;

  return (
    <>
      <header className={`hero hero--${part}`}>
        <div className="hero__who">
          {familyId && <Avatar child={child} familyId={familyId} />}
          <div className="hero__name">
            <span>{t(`today.greeting.${part}`)}</span>
            <strong>{child.name}</strong>
            <span>
              {[date, age === null ? "" : t("app.ageYears", { count: age })]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
        {meals.length > 0 && (
          <div className="hero__meals">
            <span className="hero__bar" aria-hidden="true">
              {meals.map((eaten, i) => (
                <span key={i} className={eaten ? "is-done" : undefined} />
              ))}
            </span>
            {t("today.mealsProgress", { done, total: meals.length })}
          </div>
        )}
      </header>
      <Switcher {...props} />
    </>
  );
}
