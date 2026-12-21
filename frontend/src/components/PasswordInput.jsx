import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  autoComplete,
  placeholder = '••••••••',
  error = '',
  success = '',
  required = true,
  minLength,
}) {
  const [visible, setVisible] = useState(false);
  const helperId = error ? `${id}-error` : success ? `${id}-success` : undefined;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-stone-700">
        {label}
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={helperId}
          className={`min-h-[44px] w-full rounded-xl border bg-white py-2 pl-3 pr-12 text-sm text-stone-900 placeholder:text-stone-400 transition-colors duration-150 ${
            error
              ? 'border-rose-300 bg-rose-50/30 focus-visible:outline-rose-600'
              : success
                ? 'border-emerald-300'
                : 'border-stone-200'
          }`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={
            visible
              ? `Hide ${(label || 'password').toLowerCase()}`
              : `Show ${(label || 'password').toLowerCase()}`
          }
          aria-pressed={visible}
          className="pw-press absolute inset-y-0 right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-xl text-stone-500 hover:text-stone-900"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="animate-fade-in-up mt-1 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}
      {!error && success && (
        <p
          id={`${id}-success`}
          className="animate-fade-in-up mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700"
        >
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          {success}
        </p>
      )}
    </div>
  );
}
