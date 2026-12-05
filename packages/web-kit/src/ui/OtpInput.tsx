import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';

export function OtpInput({ length, onComplete, error, disabled }: { length: number; onComplete: (code: string) => void; error?: boolean; disabled?: boolean }) {
  const [vals, setVals] = useState<string[]>(() => Array(length).fill(''));
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (error) {
      setVals(Array(length).fill(''));
      refs.current[0]?.focus();
    }
  }, [error, length]);

  /** Write digits starting at box i (one from typing, several from paste / SMS autofill). */
  const fill = (i: number, digits: string[]) => {
    if (!digits.length) return;
    const next = [...vals];
    digits.slice(0, length - i).forEach((d, k) => (next[i + k] = d));
    setVals(next);
    refs.current[Math.min(i + digits.length, length - 1)]?.focus();
    if (next.every(Boolean)) onComplete(next.join(''));
  };

  const onChange = (i: number, raw: string) => {
    let typed = raw.replace(/\D/g, '');
    // The box already held a digit: keep only what was added.
    if (vals[i] && typed.length > 1 && typed.startsWith(vals[i]!)) typed = typed.slice(1);
    else if (vals[i] && typed.length > 1 && typed.endsWith(vals[i]!)) typed = typed.slice(0, -1);
    fill(i, typed.split(''));
  };

  const onPaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    const digits = e.clipboardData.getData('text').replace(/\D/g, '').split('');
    if (digits.length) {
      e.preventDefault();
      fill(i, digits);
    }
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
          value={v}
          disabled={disabled}
          onChange={(e) => onChange(i, e.target.value)}
          onPaste={(e) => onPaste(i, e)}
          onKeyDown={(e) => onKey(i, e)}
        />
      ))}
    </div>
  );
}
