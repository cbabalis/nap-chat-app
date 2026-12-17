// Making or changing one of the family's own trackers (M14). Fields and choices can be added,
// renamed and put away, but not removed or retyped once they exist: entries already have values
// for them (shared/custom.ts, editKeepsEntries).
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  CUSTOM_COLORS,
  CUSTOM_FIELD_TYPES,
  CUSTOM_ICONS,
  CUSTOM_LIMITS,
  newFieldKey,
  newOptionKey,
  type CustomField,
  type CustomTracker,
} from "../../../../shared/custom.ts";
import { Chips } from "../../../components/Chips";
import { Icon } from "../../../components/Icon";
import { LoadError, Loading } from "../../../components/Status";
import { ApiError, api } from "../../../lib/api";
import { refreshFamily, useCustomTrackers } from "../../../lib/queries";
import { useFamilyData } from "../useFamilyData";
import { checked, type Draft } from "./checked";

const MAXES = [5, 10, 20, 50, 100];

type Problem = "needName" | "needTwo" | "failed" | "tooMany";
const blank = (): Draft => ({ label: "", color: "mood", icon: "smile", fields: [] });

export function TrackerEditor() {
  const { id } = useParams();
  const { family, may } = useFamilyData();
  const familyId = family.data?.id;
  const customs = useCustomTrackers(familyId);
  if (family.data && !may("manageTrackers")) return <Navigate to="/family" replace />;
  if (customs.isError) return <LoadError retry={() => void customs.refetch()} />;
  if (!family.data || !customs.data) return <Loading />;
  const existing = id === "new" ? undefined : customs.data.find((x) => x.id === id);
  if (id !== "new" && !existing) return <Navigate to="/family/trackers" replace />;
  return <Form key={id} familyId={familyId!} existing={existing} />;
}

function Form({ familyId, existing }: { familyId: string; existing?: CustomTracker }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(() =>
    existing
      ? {
          label: existing.label,
          color: existing.color,
          icon: existing.icon,
          fields: existing.fields,
        }
      : blank(),
  );
  // What already exists on the server: these cannot be removed or retyped.
  const saved = new Set(existing?.fields.map((f) => f.key));
  const savedOptions = new Set(existing?.fields.flatMap((f) => f.options?.map((o) => o.key) ?? []));
  const [problem, setProblem] = useState<Problem>();

  const url = `/api/families/${familyId}/custom-trackers`;
  const save = useMutation({
    mutationFn: async ({ input, archived }: { input: Draft; archived?: boolean }) =>
      existing
        ? api<CustomTracker>("PUT", `${url}/${existing.id}`, { ...input, archived })
        : api<CustomTracker>("POST", url, input),
    onSuccess: async () => {
      await refreshFamily(familyId);
      await navigate("/family/trackers", { replace: true });
    },
    onError: (e) => setProblem(e instanceof ApiError && e.status === 409 ? "tooMany" : "failed"),
  });
  const submit = (archived?: boolean) => {
    const result = checked(draft, savedOptions);
    if ("problem" in result) return setProblem(result.problem);
    setProblem(undefined);
    save.mutate({ input: stripped(result.input), archived });
  };

  const setField = (key: string, change: Partial<CustomField>) =>
    setDraft((d) => ({
      ...d,
      fields: d.fields.map((f) => (f.key === key ? { ...f, ...change } : f)),
    }));
  const addField = () =>
    setDraft((d) => ({
      ...d,
      fields: [...d.fields, { key: newFieldKey(), type: "enum", label: "", options: twoOptions() }],
    }));
  const changeType = (key: string, type: CustomField["type"]) =>
    setField(key, {
      type,
      options: type === "enum" || type === "multi" ? twoOptions() : undefined,
      max: type === "number" ? 20 : undefined,
    });

  return (
    <div className="page">
      <h1>{existing ? existing.label : t("custom.newTitle")}</h1>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit(existing?.archived);
        }}
      >
        <label className="field">
          {t("custom.name")}
          <input
            maxLength={CUSTOM_LIMITS.label}
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
          />
        </label>
        <Chips
          legend={t("custom.color")}
          value={draft.color}
          onChange={(color) => setDraft({ ...draft, color })}
          options={CUSTOM_COLORS.map((c) => ({ value: c, label: t(`custom.colors.${c}`) }))}
        />
        <Chips
          legend={t("custom.icon")}
          value={draft.icon}
          onChange={(icon) => setDraft({ ...draft, icon })}
          options={CUSTOM_ICONS.map((i) => ({ value: i, label: t(`custom.icons.${i}`) }))}
        />
        <span
          className="trackerdot trackerdot--big"
          style={{ background: `var(--t-${draft.color})` }}
        >
          <Icon name={draft.icon} />
        </span>

        <h2>{t("custom.fields")}</h2>
        <p className="muted">{t("custom.fieldsHint")}</p>
        {draft.fields.map((f) => (
          <fieldset
            key={f.key}
            className="card stack"
            aria-label={f.label || t("custom.fieldName")}
          >
            <label className="field">
              {t("custom.fieldName")}
              <input
                maxLength={CUSTOM_LIMITS.label}
                value={f.label}
                onChange={(e) => setField(f.key, { label: e.target.value })}
              />
            </label>
            {saved.has(f.key) ? (
              <p className="meta">
                {t(`custom.types.${f.type}`)} · {t("custom.typeLocked")}
              </p>
            ) : (
              <Chips
                legend={t("custom.type")}
                value={f.type}
                onChange={(type) => changeType(f.key, type)}
                options={CUSTOM_FIELD_TYPES.map((x) => ({
                  value: x,
                  label: t(`custom.types.${x}`),
                }))}
              />
            )}
            {f.options && (
              <Options
                field={f}
                kept={savedOptions}
                onChange={(options) => setField(f.key, { options })}
              />
            )}
            {f.type === "number" && (
              <Chips
                legend={t("custom.max")}
                value={String(f.max ?? 20)}
                onChange={(v) => setField(f.key, { max: Number(v) })}
                options={MAXES.map((n) => ({ value: String(n), label: String(n) }))}
              />
            )}
            {saved.has(f.key) ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setField(f.key, { hidden: f.hidden ? undefined : true })}
              >
                {f.hidden ? t("custom.restore") : t("custom.hide")}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setDraft((d) => ({ ...d, fields: d.fields.filter((x) => x !== f) }))}
              >
                {t("app.delete")}
              </button>
            )}
          </fieldset>
        ))}
        {draft.fields.length < CUSTOM_LIMITS.fields && (
          <button type="button" className="btn btn--secondary" onClick={addField}>
            {t("custom.addField")}
          </button>
        )}

        {problem && (
          <p className="error" role="alert">
            {t(`custom.${problem}`, { count: CUSTOM_LIMITS.trackers })}
          </p>
        )}
        <button className="btn" disabled={save.isPending}>
          {t("custom.save")}
        </button>
        {existing && (
          <>
            <p className="muted">{t("custom.archiveExplain")}</p>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={save.isPending}
              onClick={() => submit(!existing.archived)}
            >
              {existing.archived ? t("custom.unarchive") : t("custom.archive")}
            </button>
          </>
        )}
      </form>
    </div>
  );
}

const twoOptions = () => [
  { key: newOptionKey(), label: "" },
  { key: newOptionKey(), label: "" },
];

function Options({
  field,
  kept,
  onChange,
}: {
  field: CustomField;
  /** The choices that exist on the server: put away, never removed. */
  kept: Set<string>;
  onChange: (options: NonNullable<CustomField["options"]>) => void;
}) {
  const { t } = useTranslation();
  const options = field.options!;
  const set = (key: string, change: Partial<(typeof options)[number]>) =>
    onChange(options.map((o) => (o.key === key ? { ...o, ...change } : o)));
  return (
    <div className="stack">
      {options.map((o, i) => (
        <div key={o.key} className="row">
          <label className="field">
            <span className="visually-hidden">{t("custom.option", { n: i + 1 })}</span>
            <input
              maxLength={CUSTOM_LIMITS.option}
              placeholder={t("custom.option", { n: i + 1 })}
              value={o.label}
              onChange={(e) => set(o.key, { label: e.target.value })}
            />
          </label>
          {kept.has(o.key) ? (
            <button
              type="button"
              className="btn btn--text"
              onClick={() => set(o.key, { hidden: o.hidden ? undefined : true })}
            >
              {o.hidden ? t("custom.restore") : t("custom.hide")}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--text"
              onClick={() => onChange(options.filter((x) => x !== o))}
            >
              {t("app.delete")}
            </button>
          )}
        </div>
      ))}
      {options.length < CUSTOM_LIMITS.options && (
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => onChange([...options, { key: newOptionKey(), label: "" }])}
        >
          {t("custom.addOption")}
        </button>
      )}
    </div>
  );
}

/** Only what the server's schema takes. */
function stripped(input: Draft): Draft {
  return {
    ...input,
    fields: input.fields.map((f) => ({
      ...f,
      options: f.options?.map(({ key, label, hidden }) => ({
        key,
        label,
        ...(hidden ? { hidden } : {}),
      })),
    })),
  };
}
