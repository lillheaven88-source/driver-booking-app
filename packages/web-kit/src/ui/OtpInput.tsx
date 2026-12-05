import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

export function OtpInput({ length, onComplete, error, disabled }: { length: number; onComplete: (code: string) => void; error?: boolean; disabled?: boolean }) {
  const [vals, setVals] = useState<string[]>(() => Array(length).fill(''));
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (error) {
      setVals(Array(length).fill(''));
      refs.current[0]?.focus();
    }
  }, [error, length]);

  const set = (i: number, v: string) => {
    const d = v.replace(/\D/g, '').slice(-1);
    if (!d) return;
    const next = [...vals];
    next[i] = d;
    setVals(next);
    if (i < length - 1) refs.current[i + 1]?.focus();
    if (next.every(Boolean)) onComplete(next.join(''));
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !vals[i] && i > 0) {
      const next = [...vals];
      next[i - 1] = '';
      setVals(next);
      refs.current[i - 1]?.focus();
    }
  };

  return (
    <div className={`otp-input${error ? ' error' : ''}`}>
      {vals.map((v, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          maxLength={1}
          value={v}
          disabled={disabled}
          onChange={(e) => set(i, e.target.value)}
          onKeyDown={(e) => onKey(i, e)}
        />
      ))}
    </div>
  );
}
