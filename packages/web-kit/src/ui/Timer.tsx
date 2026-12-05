import { useEffect, useState } from 'react';
import { formatClock } from '../format.ts';

/** Elapsed time since `since`, ticking every second. */
export function Timer({ since, now = Date.now, className = 'timer' }: { since: number; now?: () => number; className?: string }) {
  const [t, setT] = useState(now());
  useEffect(() => {
    const id = setInterval(() => setT(now()), 1000);
    return () => clearInterval(id);
  }, [now]);
  return <div className={className} aria-live="off">{formatClock(t - since)}</div>;
}

/** Hook form for components that need the ticking clock value. */
export function useNow(intervalMs = 1000, now: () => number = Date.now): number {
  const [t, setT] = useState(now());
  useEffect(() => {
    const id = setInterval(() => setT(now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, now]);
  return t;
}
