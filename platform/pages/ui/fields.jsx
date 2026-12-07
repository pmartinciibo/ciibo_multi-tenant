import React, { useId, useLayoutEffect, useRef } from 'react';

// A labelled form field. The label sits above the control and is tied to it by id.
export function Field({ label, hint, full = false, children }) {
  const id = useId();
  const control = React.Children.only(children);
  return (
    <div className={full ? 'field full' : 'field'}>
      <label htmlFor={id}>{label}</label>
      {React.cloneElement(control, { id })}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

// A group of checkboxes in an inset scroll box. selected: array of values.
export function CheckGroup({ label, options, selected, onChange, columns = false, empty = 'Nothing to choose.' }) {
  const id = useId();
  const toggle = (value) => onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  return (
    <div className="field full" role="group" aria-labelledby={id}>
      <span className="label" id={id}>{label}</span>
      <div className={columns ? 'check-list columns' : 'check-list'}>
        {options.length === 0 && <span className="faint">{empty}</span>}
        {options.map((option) => (
          <label key={option.value} className="check">
            <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

// Money typed right to left in cents: "1" → 0.01, "123" → 1.23, "1234" → 12.34. Digits only; with
// allowNegative, typing "-" flips the sign. With nullable, clearing every digit gives null.
// value and onChange use numbers (or null). Out-of-range values block the form and say why.
export function MoneyInput({ value, onChange, allowNegative = false, nullable = false, min = allowNegative ? -1e9 : 0, max = 1e9, id, required, ...rest }) {
  const ref = useRef(null);
  const empty = value === null || value === undefined || value === '';
  const cents = empty ? 0 : Math.round(Number(value) * 100);
  const display = empty && nullable ? '' : `${cents < 0 ? '-' : ''}${(Math.abs(cents) / 100).toFixed(2)}`;
  const number = empty ? null : cents / 100;
  const problem = number !== null && (number < min || number > max)
    ? `Enter an amount between ${min.toLocaleString('en-US', { minimumFractionDigits: 2 })} and ${max.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`
    : '';

  useLayoutEffect(() => {
    const input = ref.current;
    input.setCustomValidity(problem);
    if (document.activeElement === input) input.setSelectionRange(display.length, display.length);
  }, [display, problem]);

  function handle(event) {
    const raw = event.target.value;
    const digits = raw.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
    if (!digits && nullable) return onChange(null);
    const negative = allowNegative && (raw.match(/-/g) || []).length % 2 === 1;
    const amount = Number(digits || '0') / 100;
    onChange(negative ? -amount : amount);
  }

  return (
    <>
      <input
        {...rest}
        ref={ref}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="num"
        value={display}
        placeholder={nullable ? 'None' : undefined}
        required={required}
        onChange={handle}
      />
      {problem && <div className="form-error">{problem}</div>}
    </>
  );
}

// A two-letter US state code, uppercased as it is typed.
export function StateInput({ value, onChange, ...rest }) {
  return (
    <input
      {...rest}
      type="text"
      value={value}
      maxLength={2}
      autoComplete="address-level1"
      onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2))}
    />
  );
}

// A five-digit zip code.
export function ZipInput({ value, onChange, ...rest }) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={value}
      maxLength={5}
      autoComplete="postal-code"
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 5))}
    />
  );
}
