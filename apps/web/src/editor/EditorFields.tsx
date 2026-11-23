import { useState } from 'react';
import { clamp } from '@arpg/game-domain';

export function NumberField({
  label,
  value,
  min,
  max,
  step = 0.05,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label>
      {label}
      <input
        type="number"
        value={draft ?? String(value)}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={(e) => {
          setDraft(null);
          const n = e.currentTarget.valueAsNumber;
          if (!Number.isFinite(n)) return;
          const next = clamp(n, min, max);
          if (next !== value) onChange(next);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
    </label>
  );
}
