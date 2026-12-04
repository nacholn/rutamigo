'use client';

import { cn } from '@rutamigo/ui';

/** A checkbox drawn as a switch, 44px tap target. */
export function Switch({
  checked,
  onChange,
  label,
  invalid,
  describedBy,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  invalid?: boolean;
  /** id of the text that explains the setting. */
  describedBy?: string;
  disabled?: boolean;
}) {
  return (
    <label className="relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          'relative h-6 w-10 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring',
          checked ? 'bg-primary' : 'bg-input',
          invalid && 'ring-2 ring-destructive'
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full bg-card shadow-card transition-transform',
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          )}
        />
      </span>
    </label>
  );
}
