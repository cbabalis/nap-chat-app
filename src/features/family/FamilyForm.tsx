// The family's name, time zone and own places.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Family } from "../../../shared/api.ts";
import { api } from "../../lib/api";
import { refreshFamily } from "../../lib/queries";

export function FamilyForm({ family }: { family: Family }) {
  const { t } = useTranslation();
  const [name, setName] = useState(family.name);
  const [timezone, setTimezone] = useState(family.timezone);
  const [places, setPlaces] = useState(family.places);
  const [place, setPlace] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api("PATCH", `/api/families/${family.id}`, {
        name: name.trim(),
        timezone,
        places,
      }),
    onSuccess: () => refreshFamily(family.id),
  });

  function addPlace() {
    const next = place.trim();
    if (next && !places.includes(next)) setPlaces([...places, next]);
    setPlace("");
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  const zones = Intl.supportedValuesOf("timeZone");

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("familySettings.name")}
        <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        {t("familySettings.timezone")}
        <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
          {(zones.includes(timezone) ? zones : [timezone, ...zones]).map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </label>
      <fieldset className="plain stack">
        <legend>{t("familySettings.places")}</legend>
        <ul className="list">
          {places.map((p) => (
            <li key={p} className="card">
              <span>{p}</span>
              <button
                type="button"
                className="btn btn--destructive"
                aria-label={t("familySettings.removePlace", { name: p })}
                onClick={() => setPlaces(places.filter((x) => x !== p))}
              >
                {t("app.delete")}
              </button>
            </li>
          ))}
        </ul>
        <label className="field">
          {t("familySettings.newPlace")}
          <input maxLength={40} value={place} onChange={(e) => setPlace(e.target.value)} />
        </label>
        <button
          type="button"
          className="btn btn--secondary"
          disabled={!place.trim() || places.length >= 10}
          onClick={addPlace}
        >
          {t("familySettings.addPlace")}
        </button>
      </fieldset>
      {save.isError && (
        <p className="error" role="alert">
          {t("app.error")}
        </p>
      )}
      {save.isSuccess && <p role="status">{t("app.saved")}</p>}
      <button className="btn" disabled={!name.trim() || save.isPending}>
        {t("app.save")}
      </button>
    </form>
  );
}
