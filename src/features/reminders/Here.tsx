// Who else has the family open right now (docs/spec/06, 07): "Εδώ τώρα: Μαρία".
import { useTranslation } from "react-i18next";
import { usePresence } from "../../lib/queries";

interface Person {
  value: string;
  label: string;
}

export function Here({
  familyId,
  userId,
  people,
}: {
  familyId: string;
  userId: string;
  people: Person[];
}) {
  const { t, i18n } = useTranslation();
  // No member list means this role doesn't see the others: then not who is here either.
  const present = usePresence(familyId, people.length > 0).data ?? [];
  const names = people.filter((p) => p.value !== userId && present.includes(p.value));
  if (names.length === 0) return null;
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  return (
    <p className="here" role="status">
      <span className="here__dot" aria-hidden="true" />
      {t("reminders.here", { names: list.format(names.map((p) => p.label)) })}
    </p>
  );
}
