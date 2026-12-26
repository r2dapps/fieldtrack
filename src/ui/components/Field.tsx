import { useId, type InputHTMLAttributes } from 'react';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Short helper shown under the input. */
  hint?: string;
  optional?: boolean;
}

/** A text input with a label that stays visible while typing. */
export function Field({ label, hint, optional, className = '', id, ...input }: FieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className={className}>
      <label htmlFor={fieldId} className="mb-1 block text-xs font-medium text-slate-700">
        {label}
        {optional && <span className="ml-1 font-normal text-slate-400">optional</span>}
      </label>
      <input
        id={fieldId}
        aria-describedby={hint ? `${fieldId}-hint` : undefined}
        {...input}
        className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
      />
      {hint && (
        <p id={`${fieldId}-hint`} className="mt-1 text-[11px] text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}
