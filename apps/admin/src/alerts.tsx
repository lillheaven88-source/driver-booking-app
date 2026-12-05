import { formatRupees, useSocketEvent } from '@dilber/web-kit';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AdminBooking } from './types.ts';

export type Alert = { id: number; kind: string; payload: Record<string, unknown>; at: number };
type Ctx = { alerts: Alert[]; dismiss(id: number): void };
const AlertsContext = createContext<Ctx>({ alerts: [], dismiss() {} });
const MAX = 50;
let seq = 0;

/** Collects operational alerts for this browser session (newest first). */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const push = useCallback((kind: string, payload: Record<string, unknown>) => {
    setAlerts((cur) => [{ id: ++seq, kind, payload, at: Date.now() }, ...cur].slice(0, MAX));
  }, []);
  useSocketEvent<{ kind: string } & Record<string, unknown>>('admin:alert', ({ kind, ...payload }) => push(kind, payload));
  useSocketEvent<AdminBooking>('booking:update', (b) => {
    if (b.state === 'unmatched') push('no_driver', { bookingId: b.id, address: b.pickup.address, amountPaise: b.upfrontPaise });
  });
  const dismiss = useCallback((id: number) => setAlerts((cur) => cur.filter((a) => a.id !== id)), []);
  return <AlertsContext.Provider value={{ alerts, dismiss }}>{children}</AlertsContext.Provider>;
}

export const useAlerts = () => useContext(AlertsContext);

export function useAlertText() {
  const { t } = useTranslation();
  return (a: Alert) => {
    const key = `admin.alert_${a.kind}`;
    const text = t(key, { ...a.payload, amount: typeof a.payload.amountPaise === 'number' ? formatRupees(a.payload.amountPaise) : '' });
    return text === key ? t('admin.alert_generic', { kind: a.kind }) : text;
  };
}
