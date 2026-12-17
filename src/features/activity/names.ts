import type { TFunction } from "i18next";
import { customOf, type BuiltInName } from "../../../shared/activities.ts";
import { ACTIVITY_TYPES } from "../../../shared/trackers.ts";
import i18n from "../../i18n";

/** What an activity entry is called: the family's own name, or the built-in one. */
export const activityName = (t: TFunction, attrs: Record<string, unknown>) =>
  customOf(attrs)?.label ?? t(`fields.activityType.${String(attrs.type)}`);

/** Built-in names in every loaded language: typing one of these means the built-in. */
export const builtInNames = (): BuiltInName[] =>
  Object.keys(i18n.options.resources ?? {}).flatMap((lng) =>
    ACTIVITY_TYPES.map((type) => ({
      type,
      label: i18n.getFixedT(lng)(`fields.activityType.${type}`),
    })),
  );
