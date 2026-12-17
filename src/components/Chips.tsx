import { useId } from "react";

interface Props<T extends string> {
  legend: string;
  options: { value: T; label: string }[];
  /** One value for single choice, an array for multiple choice. */
  value: T | T[];
  onChange: (next: T) => void;
  className?: string;
}

/** Pills backed by real radios / checkboxes, so keyboard and screen readers work as usual. */
export function Chips<T extends string>({ legend, options, value, onChange, className }: Props<T>) {
  const name = useId();
  const multiple = Array.isArray(value);
  return (
    <fieldset className={className ? `chips ${className}` : "chips"}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="chip">
          <input
            type={multiple ? "checkbox" : "radio"}
            name={name}
            checked={multiple ? value.includes(o.value) : value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}
