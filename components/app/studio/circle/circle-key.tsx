import { cn } from '@/lib/utils';

/** One tick box of the circle's key: what it shows or hides, its colour, and how many hits it is. */
export function CircleKey({
  checked,
  onChange,
  label,
  colour,
  count,
  disabled,
  title,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: React.ReactNode;
  colour?: string;
  count?: number;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label className={cn('circle-key', !checked && 'off')} title={title}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={colour ? { accentColor: colour } : undefined}
      />
      {colour ? <i style={{ background: colour }} aria-hidden="true" /> : null}
      <span>{label}</span>
      {count === undefined ? null : <small aria-hidden="true">{count}</small>}
    </label>
  );
}
